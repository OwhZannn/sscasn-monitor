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
        got[FULL[lab]] = [x for x in ls if x != lab]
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
        return code, re.sub(r'\s+', ' ', name).strip(), n
    ins_k, ins, n_ins = cnn('ins')
    jab_k, jab, n_jab = cnn('jab')
    lok_k, lok, _ = cnn('lok')
    jf_k, jf, n_jf = cnn('jf')
    pr = got['ped']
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
                cell.setdefault(k, []).append(w[4])
        get = lambda k: ' '.join(cell.get(k, []))
        r = dict(ped=re.sub(r'\s+', ' ', get('Pendidikan')).strip(),
                 twk=num(get('TWK')), tiu=num(get('TIU')), tkp=num(get('TKP')), tot=num(get('Total')),
                 ket=get('Keterangan').strip())
        if 'Tahun' in hdr:
            r['th'] = num(get('Tahun'))
        if integ:
            r['akhir'] = num(get('S14'))
        rows.append(r)
    return rows

def card_rows(page):
    """Kemenkes integrasi: one card per participant (no table header)."""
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
        rows.append(dict(ped=ped, twk=val('Wawasan', 250, 310), tiu=val('Intelegensi', 250, 310),
                         tkp=val('Karakteristik', 250, 310), tot=val('Intelegensi', 330, 390), ket=ket, akhir=None))
    return rows

def rows_of(p, lines, integ):
    r = detail_rows(lines, integ)
    if not r and integ and any(l['text'].startswith('Informasi Hasil Integrasi') for l in lines):
        r = card_rows(p)
    return r

def parse(path, src):
    d = pymupdf.open(path)
    formasi, cur = [], None
    for pno in range(d.page_count):
        p = d[pno]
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
