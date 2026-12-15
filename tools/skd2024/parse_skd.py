"""Parse BKN SKD 2024 result PDFs into per-formasi records (no names / no participant numbers kept).

usage: python -I parse_skd.py OUT.json file1.pdf file2.pdf ...
"""
import sys, re, json, pymupdf
from collections import Counter

def lines_of(words, tol=2.5):
    """Group words (x0,y0,x1,y1,text,...) into lines by vertical center."""
    ws = sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0]))
    out = []
    for w in ws:
        yc = (w[1] + w[3]) / 2
        if out and abs(out[-1]['y'] - yc) <= tol:
            out[-1]['w'].append(w)
        else:
            out.append({'y': yc, 'w': [w]})
    for l in out:
        l['w'].sort(key=lambda w: w[0])
        l['x0'] = l['w'][0][0]
        l['text'] = ' '.join(w[4] for w in l['w'])
    return out

FULL = {'Instansi': 'ins', 'Jabatan Formasi': 'jab', 'Lokasi Formasi': 'lok', 'Jenis Formasi': 'jf', 'Pendidikan': 'ped'}

def header(page):
    """Header rows are single text blocks: label, code, name, jumlah, ':' and '-' in some order."""
    got, span, loose = {}, {}, []
    W = page.rect.width
    for b in page.get_text('blocks'):
        if b[1] > 780 or b[1] < 130:
            continue
        ls = [x.strip() for x in b[4].split('\n') if x.strip() and x.strip() not in (':', '-')]
        lab = next((x for x in ls if x in FULL), None) if b[0] < 60 else None
        if not lab:
            loose.append((b, ls))
            continue
        if FULL[lab] in got:
            continue
        vals = [x for x in ls if x != lab]
        if ls[0] != lab and lab != 'Pendidikan':
            # a wrapped name starts above its label (Scribd copies): put code first and jumlah last
            k = next((i for i, x in enumerate(vals) if re.fullmatch(r'[A-Z]{2}\d{4,}(-\d+)?|\d+', x)), None)
            if k is not None:
                code = vals.pop(k)
                vals = [code] + [x for x in vals if not x.isdigit()] + [x for x in vals if x.isdigit()][-1:]
        got[FULL[lab]] = vals
        span[FULL[lab]] = (b[1] + b[3]) / 2
    if len(got) < 5:
        return None
    # value blocks split from their label (e.g. long Pendidikan): attach by vertical overlap
    for b, ls in loose:
        if b[0] < 100 or not ls:
            continue
        k = next((k for k, yc in span.items() if b[1] - 4 <= yc <= b[3] + 4), None)
        if k is None:
            continue
        if b[0] > W * 0.9 and len(ls) == 1 and ls[0].isdigit():
            got[k] = got[k] + ls          # the "Jumlah" cell goes last
        else:
            num_tail = [x for x in got[k] if x.isdigit() and k == 'ped']
            got[k] = [x for x in got[k] if x not in num_tail] + ls + num_tail
    def cnn(k):
        r = got[k]
        code = r[0] if r else ''
        n = int(r[-1]) if len(r) > 2 and r[-1].isdigit() else None
        name = ' '.join(r[1:-1] if n is not None else r[1:])
        return code, re.sub(r'\s+', ' ', name).strip().removeprefix('- '), n
    ins_k, ins, n_ins = cnn('ins')
    jab_k, jab, n_jab = cnn('jab')
    lok_k, lok, _ = cnn('lok')
    jf_k, jf, n_jf = cnn('jf')
    pr = got['ped']
    nums = [x for x in pr if x.isdigit()]
    if len(nums) == 1 and not pr[-1].isdigit():    # quota sits between the lines of a wrapped pendidikan
        pr = [x for x in pr if not x.isdigit()] + nums
    kuota = int(pr[-1]) if pr and pr[-1].isdigit() else None
    ped = ' '.join(pr[:-1] if kuota is not None else pr)
    ped = re.sub(r'\(\d+\)\s*', '', ped)
    ped = re.sub(r'(?<=[A-Z])-\s+(?=[A-Z])', '-', ped)
    ped = re.sub(r'\s+', ' ', ped).strip()
    return dict(insK=ins_k, ins=ins, jabK=jab_k, jab=jab, lokK=lok_k, lok=lok, jfK=jf_k, jf=jf,
                ped=ped, nIns=n_ins, nJab=n_jab, nJf=n_jf, kuota=kuota)

def num(s):
    s = s.replace('%', '').replace(',', '.')
    try:
        return float(s) if '.' in s else int(s)
    except ValueError:
        return None

def rekap_row(lines, ncols):
    """Find the numbered column row (1..ncols) and the data row beneath it."""
    for i, l in enumerate(lines):
        toks = [w[4] for w in l['w']]
        if toks == [str(n) for n in range(1, ncols + 1)]:
            centers = [(w[0] + w[2]) / 2 for w in l['w']]
            data = lines[i + 1] if i + 1 < len(lines) else None
            if not data:
                return None
            row = [None] * ncols
            for w in data['w']:
                c = (w[0] + w[2]) / 2
                j = min(range(ncols), key=lambda j: abs(centers[j] - c))
                row[j] = w[4]
            return row
    return None

def detail_rows(lines, integ):
    # header words
    hdr = {}
    for l in lines:
        for w in l['w']:
            t = w[4]
            if t in ('TWK', 'TIU', 'TKP', 'Total', 'Keterangan', 'Nama') and t not in hdr:
                hdr[t] = ((w[0] + w[2]) / 2, l['y'])
    if not all(k in hdr for k in ('TWK', 'TIU', 'TKP', 'Total', 'Keterangan')):
        return []
    top = max(v[1] for v in hdr.values())
    # pendidikan/tahun headers in the table (x>150, below "Halaman")
    for l in lines:
        for w in l['w']:
            if w[4] in ('Pendidikan', 'Tahun', 'Tanggal', 'Nilai/IPK') and w[0] > 150 and abs(l['y'] - top) < 25 and w[4] not in hdr:
                hdr[w[4]] = ((w[0] + w[2]) / 2, l['y'])
    if integ:
        # numbered row "(1) .. (15)" gives exact centers
        for l in lines:
            toks = [w[4] for w in l['w']]
            if toks[:3] == ['(1)', '(2)', '(3)']:
                cs = {t: (w[0] + w[2]) / 2 for t, w in zip(toks, l['w'])}
                top = l['y']
                hdr = {'Pendidikan': (cs['(5)'], top), 'TWK': (cs['(7)'], top), 'TIU': (cs['(8)'], top),
                       'TKP': (cs['(9)'], top), 'Total': (cs['(10)'], top), 'Keterangan': (cs['(15)'], top),
                       'Nama': (cs['(3)'], top), 'Tanggal': (cs['(4)'], top), 'Nilai/IPK': (cs['(6)'], top),
                       'S11': (cs['(11)'], top), 'S12': (cs['(12)'], top), 'S13': (cs['(13)'], top), 'S14': (cs['(14)'], top)}
                break
    cols = sorted(hdr.items(), key=lambda kv: kv[1][0])
    body = [l for l in lines if l['y'] > top + 4 and not l['text'].startswith('Laporan digenerate')]
    anchors = [l for l in body if l['w'][0][0] < 50 and re.fullmatch(r'\d+', l['w'][0][4])]
    rows = []
    for i, a in enumerate(anchors):
        lo = (anchors[i - 1]['y'] + a['y']) / 2 if i else top + 4
        hi = (a['y'] + anchors[i + 1]['y']) / 2 if i + 1 < len(anchors) else a['y'] + (a['y'] - lo)
        cell = {}
        for l in body:
            if not (lo < l['y'] <= hi):
                continue
            for w in l['w']:
                c = (w[0] + w[2]) / 2
                if c < 60:
                    continue
                k = min(cols, key=lambda kv: abs(kv[1][0] - c))[0]
                if k in ('Tahun', 'Nilai/IPK') and re.search(r'[A-Za-z]{2}', w[4]):
                    k = 'Pendidikan'    # a long jurusan spills into the numeric column on its right
                cell.setdefault(k, []).append(w[4])
        get = lambda k: ' '.join(cell.get(k, []))
        r = dict(ped=re.sub(r'\s+', ' ', get('Pendidikan')).strip(),
                 twk=num(get('TWK')), tiu=num(get('TIU')), tkp=num(get('TKP')), tot=num(get('Total')),
                 ket=get('Keterangan').strip())
        if 'Tahun' in hdr:
            r['th'] = num(get('Tahun'))
        if integ:
            r['skb'] = num(get('S12'))
            r['akhir'] = num(get('S14'))
        rows.append(r)
    return rows

def card_rows(page):
    """Integration report with one card per participant (no shared table header)."""
    ws = page.get_text('words')
    near = lambda a, b: abs(a - b) < 4
    anchors = sorted((w for w in ws if re.fullmatch(r'\d{17}', w[4]) and w[0] < 120), key=lambda w: w[1])
    rows = []
    for i, a in enumerate(anchors):
        lo, hi = a[1] - 5, (anchors[i + 1][1] - 5 if i + 1 < len(anchors) else 1e9)
        cw = [w for w in ws if lo <= w[1] < hi]
        def label_y(t):
            for w in cw:
                if w[4] == t:
                    return (w[1] + w[3]) / 2
        def val(t, x0, x1):
            y = label_y(t)
            if y is None:
                return None
            for w in cw:
                if x0 <= w[0] <= x1 and abs((w[1] + w[3]) / 2 - y) < 4 and re.fullmatch(r'[\d.,]+', w[4]):
                    return num(w[4])
        # pendidikan: under the number, or (when long) wrapped in a column to its right
        lab = {w[5] for w in ws if w[4] in ('Informasi', 'Pendidikan')}
        ped = ' '.join(w[4] for w in sorted(ws, key=lambda w: (round(w[1]), w[0]))
                       if 60 <= w[0] < 215 and a[1] - 14 <= w[1] < a[1] + 36 and w[5] not in lab and w is not a)
        ket = ' '.join(w[4] for w in cw if w[0] > 530 and re.fullmatch(r'[A-Z][A-Z/\-0-9]*', w[4]) and w[4] != 'IPK')
        skb = None
        lines = lines_of(cw)
        heading = next((l['y'] for l in lines if 'Skor SKB Total Bobot 60%' in l['text']), None)
        if heading is not None:
            for line in lines:
                if line['y'] <= heading:
                    continue
                total = next((num(w[4]) for w in line['w'] if 405 <= w[0] < 438), None)
                weighted = next((num(w[4]) for w in line['w'] if 444 <= w[0] < 480), None)
                if total is not None and weighted is not None and abs(total * .6 - weighted) < .001:
                    skb = total
                    break
        rows.append(dict(ped=ped, twk=val('Wawasan', 250, 310), tiu=val('Intelegensi', 250, 310),
                         tkp=val('Karakteristik', 250, 310), tot=val('Intelegensi', 330, 390),
                         ket=ket, skb=skb, akhir=None))
    return rows

def rows_of(p, lines, integ):
    r = detail_rows(lines, integ)
    if not r and integ and any(l['text'].startswith('Informasi Hasil Integrasi') for l in lines):
        r = card_rows(p)
    return r

class Glued:
    """Page whose PDF stores every letter on its own and no spaces (Bappenas): rebuild words from
    letter positions and scale the page to the usual 842 pt width, so the parser sees a normal page."""
    W = 842.0

    def __init__(self, page, adv):
        k = self.W / page.rect.width
        self.rect = pymupdf.Rect(0, 0, self.W, page.rect.height * k)
        self.words, self.blocks = [], []
        for bn, b in enumerate(page.get_text('rawdict')['blocks']):
            rows = {}
            for c, key, box in glyphs(b):
                rows.setdefault(round(c['origin'][1]), []).append((c['origin'][0], c['c'], key, box))
            segs, box_b = [], None
            for ln, y in enumerate(sorted(rows)):
                cells, prev, space = [], None, False
                row = sorted(rows[y])
                for x, ch, key, box in row:
                    if ch.isspace():
                        space = True
                        continue
                    size = key[1]
                    gap = 99 if prev is None else x - prev[0] - adv(prev[1][2]) * prev[1][1]
                    prev = (x, key)
                    if gap > size or not cells:
                        cells.append([])
                    if space or gap > 0.14 * size or not cells[-1]:
                        space = False
                        cells[-1].append([pymupdf.Rect(box), ''])
                    cells[-1][-1][0] |= pymupdf.Rect(box)
                    cells[-1][-1][1] += ch
                for words in cells:
                    segs.append(' '.join(t for _, t in words))
                    for wn, (r, t) in enumerate(words):
                        r = r * k
                        self.words.append((r.x0, r.y0, r.x1, r.y1, t, bn, ln, wn))
                        box_b = r if box_b is None else box_b | r
            if segs:
                self.blocks.append((box_b.x0, box_b.y0, box_b.x1, box_b.y1, '\n'.join(segs) + '\n', bn, 0))

    def get_text(self, kind):
        return self.words if kind == 'words' else self.blocks

def glyphs(block):
    for l in block.get('lines', []):
        for sp in l['spans']:
            for c in sp['chars']:
                x0, y0, _, y1 = c['bbox']
                # the reported glyph box is far wider than the letter; keep a narrow one
                yield c, (sp['font'], round(sp['size'], 1), c['c']), (x0, y0, x0 + 3, y1)

def advances(doc, pages=60):
    """Letter widths in ems: a low quantile of the distance to the next letter, pooled over fonts
    (this text layer swaps fonts from letter to letter, and the font files' own widths are off)."""
    got = {}
    for i in range(min(pages, doc.page_count)):
        for b in doc[i].get_text('rawdict')['blocks']:
            rows = {}
            for c, key, _ in glyphs(b):
                rows.setdefault(round(c['origin'][1]), []).append((c['origin'][0], key))
            for r in rows.values():
                r.sort()
                for (x, (_, size, ch)), (x2, _) in zip(r, r[1:]):
                    got.setdefault(ch, []).append((x2 - x) / size)
    cache = {ch: min(1.0, sorted(v)[len(v) // 10]) for ch, v in got.items()}
    return lambda ch: cache.get(ch, 0.55)

def glued(doc):
    page = doc[min(1, doc.page_count - 1)]
    if any('Scribd' in f[3] for f in page.get_fonts()):    # Scribd copies place every letter on its own
        return True
    ws = page.get_text('words')
    return len(ws) > 100 and sum(len(w[4]) == 1 for w in ws) > 0.8 * len(ws)

def parse(path, src):
    d = pymupdf.open(path)
    if not d.page_count:
        raise ValueError(f'PDF tidak memuat halaman yang dapat dibaca: {path}')
    formasi, cur = [], None
    adv = advances(d) if glued(d) else None
    for pno in range(d.page_count):
        p = Glued(d[pno], adv) if adv else d[pno]
        W = p.rect.width
        lines = lines_of(p.get_text('words'))
        title = ' '.join(l['text'] for l in lines[:6])
        integ = 'INTEGRASI' in title
        is_rekap = ('REKAPITULASI' in title) or ('REKAP HASIL' in title)
        h = header(p)
        if h is None:
            # continuation page: table only, belongs to the formasi before it
            if cur is not None and cur.get('wantRekap'):
                cur['rekap'] = rekap_row(lines, 10 if cur['integ'] else 14)
                cur['wantRekap'] = cur['rekap'] is None
            elif cur is not None and not is_rekap:
                cur['rows'].extend(rows_of(p, lines, cur['integ']))
            continue
        key = (h['jab'], h['lok'], h['jf'])
        if is_rekap:
            row = rekap_row(lines, 10 if integ else 14)
            cur = dict(src=src, integ=integ, page=pno + 1, **h, rekap=row, rows=[], wantRekap=row is None)
            formasi.append(cur)
        else:
            if cur is not None:
                cur['wantRekap'] = False
            if cur is None or (cur['jab'], cur['lok'], cur['jf']) != key:
                cur = dict(src=src, integ=integ, page=pno + 1, **h, rekap=None, rows=[])
                formasi.append(cur)
            cur['rows'].extend(rows_of(p, lines, integ))
    return unique(formasi)

def unique(formasi):
    """Some PDFs (PUPR, KPU, LKPP, BRIN) hold the whole report twice, with the text cut differently in
    each copy. They show up as quotas adding to exactly twice the header total: keep the first copy."""
    total = formasi[0]['nIns'] if formasi else None
    if not total or sum(f['kuota'] or 0 for f in formasi) != 2 * total:
        return formasi
    acc = 0
    for k, f in enumerate(formasi):
        acc += f['kuota'] or 0
        if acc == total:
            return formasi[:k + 1]
    return formasi

if __name__ == '__main__':
    out = sys.argv[1]
    allf = []
    for f in sys.argv[2:]:
        src = re.sub(r'^[0-9a-f]{8}-', '', f.rsplit('/', 1)[-1])[:-4].strip()
        fs = parse(f, src)
        kets = Counter(r['ket'] for x in fs for r in x['rows'])
        print(f'{src}: {len(fs)} formasi, {sum(len(x["rows"]) for x in fs)} baris, ket={dict(kets.most_common(8))}', flush=True)
        allf += fs
    json.dump(allf, open(out, 'w'))
