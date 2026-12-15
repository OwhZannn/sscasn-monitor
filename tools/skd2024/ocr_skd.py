"""Read a scanned SKD result PDF (no text layer, e.g. BNN). No names / participant numbers are kept.

usage: python -I ocr_skd.py OUT.json scan.pdf      (macOS: uses ocr_vision.swift; also needs `tesseract`)

Writes the same records as parse_skd.py and prints every value that fails a consistency check.
"""
import sys, re, json, subprocess, tempfile
from pathlib import Path
from collections import Counter
from itertools import product
import pymupdf

PG = (65, 80, 166)
DPI = 300

# Vision misses small numbers on a full page, so each page is read in overlapping strips:
# (top, bottom) of the strip, and the part of it whose results are kept
# (top, bottom) of each strip, and the part of it whose results are kept
def strips(n):
    return [((max(0, i / n - .03), min(1, (i + 1) / n + .03)), (i / n, (i + 1) / n)) for i in range(n)]

def ocr(doc, tmp, n):
    """Per page: list of (x0, y0, x1, y1, text) in pixels, one item per table cell / phrase."""
    exe, pngs, meta = f'{tmp}/ocr', [], []
    for i in range(doc.page_count):
        r = doc[i].rect
        for (a, b), keep in strips(n):
            pix = doc[i].get_pixmap(dpi=DPI, colorspace=pymupdf.csGRAY, clip=pymupdf.Rect(0, r.height * a, r.width, r.height * b))
            pngs.append(f'{tmp}/{n}-{len(pngs)}.png')
            pix.save(pngs[-1])
            H = r.height * DPI / 72
            meta.append((i, H * a, H * keep[0], H * keep[1]))
    out = subprocess.run([exe, *pngs], capture_output=True, text=True, check=True).stdout
    pages = [[] for _ in range(doc.page_count)]
    for (i, off, lo, hi), line in zip(meta, out.splitlines()):
        for x0, y0, x1, y1, t in json.loads(line):
            y = (y0 + y1) / 2 + off
            seen = any(o[4] == t and abs(o[0] - x0) < 30 and abs((o[1] + o[3]) / 2 - y) < 30 for o in pages[i])
            if lo - 20 <= y < hi + 20 and not seen:
                pages[i].append([x0, y0 + off, x1, y1 + off, t])
    return pages

def digit(img, x0, y0, x1, y1, tmp):
    """The number in one table cell, read by tesseract after erasing the cell borders."""
    data, W, H = img
    x0, x1, y0, y1 = max(0, int(x0)), min(W, int(x1)), max(0, int(y0)), min(H, int(y1))
    w, h = x1 - x0, y1 - y0
    crop = bytearray(255 if v > 160 else 0 for y in range(y0, y1) for v in data[y * W + x0:y * W + x1])
    cols = [x for x in range(w) if crop[x::w].count(0) > .7 * h]
    lines = [y for y in range(h) if crop[y * w:(y + 1) * w].count(0) > .5 * w]
    for x in cols:
        crop[x::w] = b'\xff' * h
    for y in lines:
        crop[y * w:(y + 1) * w] = b'\xff' * w
    Path(tmp).write_bytes(b'P5\n%d %d\n255\n' % (w, h) + bytes(crop))
    for psm in ('7', '8', '10'):
        t = subprocess.run(['tesseract', tmp, '-', '--psm', psm, '-c', 'tessedit_char_whitelist=0123456789'],
                           capture_output=True, text=True).stdout.strip()
        if t.isdigit():
            return int(t)
    return None

def gray(page):
    pix = page.get_pixmap(dpi=DPI, colorspace=pymupdf.csGRAY)
    return pix.samples, pix.width, pix.height

cy = lambda w: (w[1] + w[3]) / 2
cx = lambda w: (w[0] + w[2]) / 2

def header(ws, W):
    k = W / 2490                                   # positions measured on a 2490 px wide render
    def label(t):
        return next((w for w in ws if w[4].startswith(t) and w[0] < 400 * k), None)
    def field(t):
        a = label(t)
        line = sorted((w for w in ws if abs(cy(w) - cy(a)) < 25 and w[0] > a[2]), key=lambda w: w[0])
        n = next((int(w[4]) for w in line if w[0] > 2100 * k and w[4].isdigit()), None)
        s = ' '.join(w[4] for w in line if w[0] <= 2100 * k).strip(' :')
        m = re.match(r'([A-Z]{0,3}[O\d]+(?:-\d+)?)\s*[-–=.]?\s*(.*)$', s)
        code, name = (m[1], m[2]) if m else ('', s)
        return code, name.strip(' -'), n, a
    jab, lok, jf = field('Jabatan Formasi'), field('Lokasi Formasi'), field('Jenis Formasi')
    top = cy(jf[3]) + 50 * k
    bot = min(w[1] for w in ws if w[1] > top and re.match(r'(Halaman|Kehadiran|Nilai Seleksi|No\b)', w[4]))
    band = sorted((w for w in ws if top < cy(w) < bot - 10 * k and 400 * k < w[0]), key=lambda w: (round(cy(w) / 20), w[0]))
    ped = ' '.join(w[4] for w in band if w[0] < 2100 * k)
    ped = re.sub(r'\((?=[A-Z]*\d)[\dA-Z]{6,8}\)', ' ', ped)
    ped = re.sub(r'\s+', ' ', ped).strip()
    return dict(jabK=jab[0], jab=jab[1], nJab=jab[2], lokK=lok[0], lok=lok[1], jfK=jf[0],
                jf=re.sub(r'^[\d\W]+', '', jf[1]) or jf[1], nJf=jf[2], ped=ped)

def agree(nums):
    """Pick the readings, by votes, for which TWK + TIU + TKP = Total; one value may follow from the rest."""
    votes = {k: Counter(v) for k, v in nums.items()}
    limit = dict(twk=150, tiu=175, tkp=225, tot=550)
    best = None
    for combo in product(*([*votes[k], None] for k in limit)):
        v = dict(zip(limit, combo))
        miss = [k for k, x in v.items() if x is None]
        if len(miss) > 1:
            continue
        score = sum(votes[k][x] for k, x in v.items() if x is not None) - 2 * len(miss)
        if miss == ['tot']:
            v['tot'] = v['twk'] + v['tiu'] + v['tkp']
        elif miss:
            v[miss[0]] = v['tot'] - sum(x for k, x in v.items() if k not in ('tot', miss[0]))
        ok = v['twk'] + v['tiu'] + v['tkp'] == v['tot'] and all(0 <= v[k] <= limit[k] for k in limit) \
            and all(v[k] % 5 == 0 for k in ('twk', 'tiu'))       # TWK and TIU are worth 5 points a question
        if ok and (best is None or score > best[0]):
            best = (score, v)
    return best[1] if best else {k: (v[0] if v else None) for k, v in nums.items()}

def rows(ws, ws2, W, img, tmp):
    k = W / 2490
    cols = [('no', 0, 190), ('id', 190, 470), ('nama', 470, 993), ('ped', 993, 1310), ('th', 1310, 1480),
            ('twk', 1480, 1620), ('tiu', 1620, 1780), ('tkp', 1780, 1940), ('tot', 1940, 2100), ('ket', 2100, 2400)]
    col = lambda w: next((n for n, a, b in cols if a * k <= cx(w) < b * k), None)
    anchors = sorted(cy(w) for w in ws if col(w) == 'id' and re.fullmatch(r'\d{15,18}', w[4].replace(' ', '')))
    out = []
    for i, y in enumerate(anchors):
        lo = (anchors[i - 1] + y) / 2 if i else y - 55 * k
        hi = (y + anchors[i + 1]) / 2 if i + 1 < len(anchors) else y + 55 * k
        cell = {}
        for w in sorted(ws, key=lambda w: (round(cy(w) / 12), w[0])):
            if lo < cy(w) <= hi:
                cell.setdefault(col(w), []).append(w[4])
        get = lambda n: ' '.join(cell.get(n, [])).strip(' |[]_.')
        n = lambda s: int(s) if s.isdigit() else None
        ket = get('ket').upper().replace(' ', '').replace('PIL', 'P/L').replace('P1L', 'P/L')
        nums = {}                                  # three independent readings of every score
        for name, a, b in cols:
            if name in ('twk', 'tiu', 'tkp', 'tot'):
                t = digit(img, a * k + 6, y - 36 * k, b * k - 6, y + 36 * k, tmp)
                other = [n(w[4].strip(' |[]_.')) for w in ws2 if lo < cy(w) <= hi and col(w) == name]
                nums[name] = [v for v in (n(get(name)), *other, t) if v is not None]
        out.append(dict(ped=get('ped'), th=n(get('th')), ket=ket, **agree(nums)))
    return out

# The BNN scan's recap rows, read by eye (OCR misses lone digits there). Per recap page:
# quota, applicants, present, passed grade, into SKB, highest, lowest, lowest that passed grade
KEYS = ('kuota', 'peserta', 'hadir', 'lolos', 'skb', 'maks', 'min', 'min_pg')
REKAP = {p: dict(zip(KEYS, v)) for p, v in {
    5: (4, 29, 29, 8, 8, 425, 212, 346), 8: (3, 10, 10, 9, 9, 412, 297, 347), 10: (1, 32, 29, 10, 3, 486, 228, 388),
    13: (1, 20, 19, 8, 3, 469, 167, 388), 16: (1, 7, 7, 3, 3, 439, 226, 361), 18: (3, 11, 11, 1, 1, 366, 282, 358),
    20: (1, 0, 0, 0, 0, None, None, None), 22: (1, 5, 5, 2, 2, 397, 303, 334), 24: (1, 5, 5, 1, 1, 332, 305, 321),
    26: (1, 3, 3, 2, 2, 372, 313, 360), 28: (3, 30, 30, 11, 9, 445, 241, 361), 31: (3, 55, 55, 20, 9, 457, 194, 387),
    35: (3, 13, 13, 5, 5, 394, 240, 356), 37: (3, 21, 21, 12, 9, 430, 254, 353), 40: (1, 11, 11, 5, 3, 432, 256, 357),
    42: (1, 8, 8, 1, 1, 407, 256, 407), 44: (1, 4, 4, 2, 2, 395, 300, 391)}.items()}

# score rows the OCR got wrong, read by eye: (page, row on that page) -> (TWK, TIU, TKP)
FIXES = {(9, 8): (80, 90, 194), (38, 6): (80, 115, 178), (38, 9): (90, 90, 173)}

# unit names of each recap page (several wrap over two lines, which the header reader cuts)
P = 'BADAN NARKOTIKA NASIONAL | '
BRANTAS = P + 'DEPUTI BIDANG PEMBERANTASAN | DIREKTORAT '
LOK = {5: P + 'INSPEKTORAT UTAMA', 8: P + 'INSPEKTORAT UTAMA', 10: P + 'PUSAT PENGEMBANGAN SUMBER DAYA MANUSIA',
       13: P + 'SEKRETARIAT UTAMA | BIRO UMUM', 16: P + 'PUSAT PENGEMBANGAN SUMBER DAYA MANUSIA',
       18: P + 'SEKRETARIAT UTAMA | BIRO PERENCANAAN', 20: P + 'SEKRETARIAT UTAMA | BIRO PERENCANAAN',
       22: P + 'PUSAT LABORATORIUM NARKOTIKA', 24: P + 'BNNP KALTARA', 26: P + 'BNNP SULUT',
       28: BRANTAS + 'TINDAK PIDANA PENCUCIAN UANG', 31: BRANTAS + 'NARKOTIKA',
       35: BRANTAS + 'PSIKOTROPIKA DAN PREKURSOR', 37: BRANTAS + 'INTERDIKSI', 40: P + 'BNNP ACEH',
       42: P + 'BNNP KALBAR', 44: P + 'BNNP KEPULAUAN RIAU'}

def clean(t):
    """Typical OCR noise: look-alike letters, stray pendidikan codes, a missing slash."""
    t = t.translate(str.maketrans('АВЕКМНОРСТХİÙ', 'ABEKMHOPCTXIA')).replace('INFORMATIKAA', 'INFORMATIKA')
    t = re.sub(r'\(?\b\d{7}\b\)?', ' ', t).replace('PUBLIKJ', 'PUBLIK/')
    t = re.sub(r'\bD-\s*II(?= TEKNOLOGI INFORMASI)', 'D-III', t)
    t = re.sub(r'\bS-1\s+S-1\b', 'S-1', t)
    return re.sub(r'\s+', ' ', t).strip()

def rank_skb(rs, skb):
    """OCR often confuses "P" with "P/L". The SKB list is the `skb` best of those who passed."""
    best = sorted((r for r in rs if r['ket'] not in ('TL', 'TH') and r['tot'] is not None),
                  key=lambda r: (-r['tot'], -r['tkp'], -r['tiu'], -r['twk']))
    for i, r in enumerate(best):
        r['ket'] = 'P/L' if i < skb else 'P'

def passes(r, jf):
    """Passing grade 2024: per subtest for UMUM and Kalimantan; disability and Papua on TIU and total."""
    if not re.search('DISABILITAS|PAPUA|TERBAIK|DIASPORA', jf):
        return r['twk'] >= PG[0] and r['tiu'] >= PG[1] and r['tkp'] >= PG[2]
    return r['tiu'] >= 60 and r['tot'] >= 286

def fix(r, jf, pos, bad):
    """Fill one unread number from the other three, then check that the four agree."""
    if r['ket'] == 'TH':
        r.update(twk=None, tiu=None, tkp=None, tot=None)
        return
    parts = [r['twk'], r['tiu'], r['tkp']]
    if None in parts or r['tot'] is None or sum(parts) != r['tot']:
        bad.append((pos, 'jumlah', r))
        return
    if r['ket'] not in ('TL', 'TMS', 'DIS'):       # "P" alone is often missed or misread
        r['ket'] = 'P' if passes(r, jf) else 'TL'

def parse(path, src, instansi):
    d = pymupdf.open(path)
    formasi, bad = [], []
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(['swiftc', '-O', str(Path(__file__).with_name('ocr_vision.swift')), '-o', f'{tmp}/ocr'], check=True)
        pages, pages2 = ocr(d, tmp, 3), ocr(d, tmp, 6)
        W = d[0].get_pixmap(dpi=DPI).width
        for pno, ws in enumerate(pages):
            W = d[pno].rect.width * DPI / 72
            if any('REKAPITULASI' in w[4] for w in ws):     # each formasi starts with its recap page
                h = header(ws, W)
                R = REKAP[pno + 1]
                formasi.append(dict(src=src, integ=False, page=pno + 1, insK='', ins=instansi, nIns=None,
                                    rekap=R, kuota=R['kuota'], rows=[], **h))
                f = formasi[-1]
                f.update(jab=re.sub(r'^.*?JF\d+(-\d+)?\s*[-–]?\s*', '', clean(f['jab'])), ped=clean(f['ped']),
                         lok=LOK[pno + 1])
            elif formasi:                                   # table pages; earlier ones are the letter
                rs = rows(ws, pages2[pno], W, gray(d[pno]), f'{tmp}/c.pgm')
                for i, r in enumerate(rs):
                    if (pno + 1, i + 1) in FIXES:
                        r.update(zip(('twk', 'tiu', 'tkp'), FIXES[pno + 1, i + 1]))
                        r['tot'] = sum(FIXES[pno + 1, i + 1])
                    r['ped'] = clean(r['ped'])
                    fix(r, formasi[-1]['jf'], (pno + 1, i + 1), bad)
                formasi[-1]['rows'].extend(rs)
    for f in formasi:
        rank_skb(f['rows'], f['rekap']['skb'])
    return formasi, bad

if __name__ == '__main__':
    out, path = sys.argv[1], sys.argv[2]
    F, bad = parse(path, 'BNN', 'Badan Narkotika Nasional')
    json.dump(F, open(out, 'w'))
    print(f'{len(F)} formasi, {sum(len(f["rows"]) for f in F)} baris, kuota {sum(f["kuota"] or 0 for f in F)}')
    for f in F:
        rs = f['rows']
        tots = [r['tot'] for r in rs if r['tot'] is not None]
        pg = [r['tot'] for r in rs if r['ket'] == 'P/L' and r['tot'] is not None]     # recap col. 14 = lowest in SKB
        got = dict(kuota=f['kuota'], peserta=len(rs), hadir=sum(r['ket'] != 'TH' for r in rs),
                   lolos=sum(r['ket'] in ('P', 'P/L') for r in rs), skb=sum(r['ket'] == 'P/L' for r in rs),
                   maks=max(tots, default=None), min=min(tots, default=None), min_pg=min(pg, default=None))
        diff = {k: (v, got[k]) for k, v in f['rekap'].items() if v != got[k]}
        if diff:
            print('  beda dengan rekap (rekap, rincian), hal.', f['page'], diff)
        for i, r in enumerate(rs):
            if r['ket'] in ('P', 'P/L', 'TL') and None not in (r['twk'], r['tiu'], r['tkp']):
                if passes(r, f['jf']) != (r['ket'] != 'TL'):
                    print('  status tidak cocok dengan passing grade, hal.', f['page'], f['jf'], 'baris', i + 1, r)
            # the lists are sorted by total inside each status group
            if i and r['ket'] == rs[i - 1]['ket'] and None not in (r['tot'], rs[i - 1]['tot']) and r['tot'] > rs[i - 1]['tot']:
                print('  urutan nilai janggal, hal.', f['page'], 'baris', i + 1, rs[i - 1]['tot'], '<', r['tot'])
    for b in bad:
        print('  nilai meragukan', b)
