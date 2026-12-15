"""Build web/data/skd2024.json from parsed SKD 2024 data. Aggregates only: no names, no participant numbers.

usage: python -I build_skd.py skd_raw.json OUT.json [--integrasi INTEGRASI.json]
                                 [--carry OLD.json ["Nama instansi" ...]]

--carry copies the rows of the named instansi from an earlier OUT.json, for sources that can no
longer be downloaded (mahkamahagung.go.id has blocked automated downloads since Dec 2026).
With no names, --carry retains all instansi not present in the new input.
"""
import argparse, re, json
from collections import defaultdict

PG = {'twk': 65, 'tiu': 80, 'tkp': 166}   # passing grade formasi UMUM 2024 (KepmenPANRB 321/2024)
KDB = 'Kementerian Pendidikan, Kebudayaan, Riset dan Teknologi'
INS26 = {
    'Kementerian Lingkungan Hidup dan Kehutanan': 'Kementerian Kehutanan',
    # Kemdikbudristek 2024 dipecah per unit (lihat split_ins): PTN -> Kemendiktisaintek, dst.
    KDB + ' (PTN)': 'Kementerian Pendidikan Tinggi, Sains, dan Teknologi',
    KDB + ' (Kebudayaan)': 'Kementerian Kebudayaan',
    KDB + ' (Pusat)': 'Kementerian Pendidikan Dasar dan Menengah',
    'Kementerian Koperasi dan Usaha Kecil dan Menengah': 'Kementerian Koperasi',
    'Kementerian Pertanian': 'Kementerian Pertanian',
    'Badan Intelijen Negara': 'Badan Intelijen Negara',
    'Badan Pemeriksa Keuangan': 'Badan Pemeriksa Keuangan',
    'Badan Pusat Statistik': 'Badan Pusat Statistik',
    'Mahkamah Agung RI': 'Mahkamah Agung RI',
    'Kementerian Kesehatan': 'Kementerian Kesehatan',
    'Kejaksaan Agung': 'Kejaksaan Republik Indonesia',
    'Badan Kependudukan dan Keluarga Berencana Nasional':
        'Kementerian Kependudukan Dan Pembangunan Keluarga/Badan Kependudukan Dan Keluarga Berencana Nasional',
    'Kementerian Komunikasi dan Informatika': 'Kementerian Komunikasi dan Digital',
    # Kemenkumham 2024 dipecah pada 2026; dipetakan ke Kementerian Hukum (formasi HAM 2026 tidak dipisah).
    'Kementerian Hukum dan Hak Asasi Manusia': 'Kementerian Hukum',
    # instansi lain yang membuka formasi 2026 dengan nama sama: Kemlu, BPKP, KKP (lihat default di main)
}
SHORT = {
    'Kementerian Lingkungan Hidup dan Kehutanan': 'KLHK',
    KDB + ' (PTN)': 'Kemdikbudristek: PTN',
    KDB + ' (Kebudayaan)': 'Kemdikbudristek: Kebudayaan',
    KDB + ' (Pusat)': 'Kemdikbudristek: Pusat',
    'Kementerian Koperasi dan Usaha Kecil dan Menengah': 'Kemenkop UKM',
    'Kementerian Pertanian': 'Kementan',
    'Badan Intelijen Negara': 'BIN',
    'Badan Pemeriksa Keuangan': 'BPK',
    'Badan Pusat Statistik': 'BPS',
    'Mahkamah Agung RI': 'MA',
    'Kementerian Kesehatan': 'Kemenkes',
    'Kementerian Koordinator Bidang Perekonomian': 'Kemenko Perekonomian',
    'Kementerian Koordinator Bidang Pembangunan Manusia dan Kebudayaan': 'Kemenko PMK',
    'Kementerian Pekerjaan Umum dan Perumahan Rakyat': 'Kementerian PUPR',
    'Kementerian Luar Negeri': 'Kemlu',
    'Kementerian Perhubungan': 'Kemenhub',
    'Kementerian Perdagangan': 'Kemendag',
    'Kementerian Sekretariat Negara': 'Kemensetneg',
    'Kementerian Pertahanan': 'Kemhan',
    'Kementerian Ketenagakerjaan': 'Kemnaker',
    'Kementerian Kelautan dan Perikanan': 'KKP',
    'Kementerian Investasi/Badan Koordinasi Penanaman Modal': 'BKPM',
    'Badan Nasional Pencarian dan Pertolongan': 'Basarnas',
    'Badan Pengawas Pemilihan Umum': 'Bawaslu',
    'Badan Pengawas Obat dan Makanan': 'BPOM',
    'Badan Kepegawaian Negara': 'BKN',
    'Kejaksaan Agung': 'Kejaksaan',
    'Setjen KOMNAS HAM': 'Komnas HAM',
    'Otorita Ibu Kota Nusantara': 'OIKN',
    'Badan Riset dan Inovasi Nasional': 'BRIN',
    'Lembaga Kebijakan Pengadaan Barang/Jasa Pemerintah': 'LKPP',
    'Setjen WANTANNAS': 'Wantannas',
    'Arsip Nasional Republik Indonesia': 'ANRI',
    'Badan Meteorologi, Klimatologi dan Geofisika': 'BMKG',
    'Badan Pelindungan Pekerja Migran Indonesia': 'BP2MI',
    'Badan Pengawasan Keuangan dan Pembangunan': 'BPKP',
    'Badan Pangan Nasional': 'Bapanas',
    'Badan Keamanan Laut RI': 'Bakamla',
    'Badan Nasional Penanggulangan Bencana': 'BNPB',
    'Badan Pembinaan Ideologi Pancasila': 'BPIP',
    'Sekretariat Jenderal MPR': 'Setjen MPR',
    'Lembaga Administrasi Negara': 'LAN',
    'Kementerian Agraria dan Tata Ruang/Badan Pertanahan Nasional': 'ATR/BPN',
    'Kementerian Perencanaan Pembangunan Nasional/Bappenas': 'Bappenas',
    'Badan Kependudukan dan Keluarga Berencana Nasional': 'BKKBN',
    'Badan Narkotika Nasional': 'BNN',
    'Kementerian Agama': 'Kemenag',
    'Kementerian Keuangan': 'Kemenkeu',
    'Kementerian Komunikasi dan Informatika': 'Kominfo',
    'Kementerian Sosial': 'Kemensos',
    'Kementerian Pariwisata dan Ekonomi Kreatif/Badan Pariwisata dan Ekonomi Kreatif': 'Kemenparekraf',
    'Kementerian Pemuda dan Olahraga': 'Kemenpora',
    'Komisi Pemberantasan Korupsi': 'KPK',
    'Setjen Komisi Pemilihan Umum': 'KPU',
    'Setjen Dewan Perwakilan Daerah': 'Setjen DPD',
    'Sekretariat Jenderal DPR RI': 'Setjen DPR',
    'Sekretariat Jenderal Dewan Nasional Kawasan Ekonomi Khusus': 'Dewan Nasional KEK',
    'Badan Karantina Indonesia': 'Barantin',
    'Sekretariat Jenderal Komisi Yudisial': 'Komisi Yudisial',
    'Kementerian Perindustrian': 'Kemenperin',
    'Perpustakaan Nasional RI': 'Perpusnas',
    'Kementerian Koordinator Bidang Politik, Hukum, dan Keamanan': 'Kemenko Polhukam',
    'Pemerintah Kab. Karawang': 'Pemkab Karawang',
    'Pemerintah Kab. Pidie': 'Pemkab Pidie',
    'Pemerintah Kota Surabaya': 'Pemkot Surabaya',
    'Pemerintah Kab. Sukoharjo': 'Pemkab Sukoharjo',
    'Pemerintah Provinsi Kep. Bangka Belitung': 'Pemprov Kep. Bangka Belitung',
    'Pemerintah Provinsi Sulawesi Selatan': 'Pemprov Sulawesi Selatan',
    'Pemerintah Kab. Lumajang': 'Pemkab Lumajang',
    'Pemerintah Kota Yogyakarta': 'Pemkot Yogyakarta',
    'Pemerintah Kab. Sleman': 'Pemkab Sleman',
    'Pemerintah Provinsi Jawa Tengah': 'Pemprov Jawa Tengah',
    'Kementerian Pendayagunaan Aparatur Negara dan Reformasi Birokrasi': 'KemenPANRB',
    'Badan Informasi Geospasial': 'BIG',
    'Kementerian Energi dan Sumber Daya Mineral': 'ESDM',
    'Lembaga Perlindungan Saksi dan Korban': 'LPSK',
    'Kementerian Hukum dan Hak Asasi Manusia': 'Kemenkumham',
    'Pemerintah Kab. Klaten': 'Pemkab Klaten',
    'Pemerintah Kota Semarang': 'Pemkot Semarang',
    'Pemerintah Kab. Deli Serdang': 'Pemkab Deli Serdang',
    'Kementerian Dalam Negeri': 'Kemendagri',
    'Pemerintah Kab. Sumenep': 'Pemkab Sumenep',
    'Pemerintah Kab. Kebumen': 'Pemkab Kebumen',
}

def norm(s):
    s = s.upper()
    s = re.sub(r'\b([SD])-\s+(\d|I|V)', r'\1-\2', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

JEN = r'(?:S-[123]|D-(?:I|II|III|IV)|SMK|SLTA|SMA|SMU|PROFESI)'

def peserta_jur(s):
    """Applicant's own pendidikan; long names can spill into this column, so cut from the jenjang on."""
    s = norm(s)
    m = re.search(rf'(?:^|\s)((?:{JEN}|DOKTER|SPMA|SEKOLAH|PENDIDIKAN PROFESI)\b.*)$', s)
    return m.group(1) if m else s

def items(ped):
    """'D-IV/S-1 SISTEM INFORMASI/ S-1 HUKUM' -> ['D-IV SISTEM INFORMASI','S-1 SISTEM INFORMASI','S-1 HUKUM']"""
    out = []
    for part in re.split(r'/\s+', norm(ped)):
        part = part.strip(' /')
        m = re.match(rf'^((?:{JEN}/)+{JEN})\s+(.*)$', part)
        if m:
            for j in m.group(1).split('/'):
                out.append(f'{j} {m.group(2)}')
        elif part:
            out.append(part)
    return out

def subseq(a, b):
    it = iter(b)
    return all(w in it for w in a)

def canon(j, its):
    """Long applicant pendidikan wraps in the PDF and can lose a word ('PENDIDIKAN SEKOLAH' for
    'PENDIDIKAN LUAR SEKOLAH'). Map it to the one formasi item that contains its words in order."""
    if j in its:
        return j
    jen, *words = j.split()
    if not words:
        return j
    bare = ' '.join([jen] + [w for w in words if len(w) > 1])    # a stray initial from the name column
    if bare in its:
        return bare
    c = [i for i in its if i.split()[0] == jen and subseq(words, i.split()[1:])]
    if len(c) > 1:
        c = [i for i in c if i.split()[-1] == words[-1]]
    return c[0] if len(c) == 1 else j

def split_ins(f):
    """Kemdikbudristek 2024 became three ministries; split it by the eselon I unit in the lokasi."""
    if f['ins'] != KDB:
        return f['ins']
    parts = [p.strip().upper() for p in f['lok'].split('|')]
    unit = parts[1] if len(parts) > 1 else ''
    if unit == 'PERGURUAN TINGGI NEGERI':
        return KDB + ' (PTN)'
    if unit == 'DIREKTORAT JENDERAL KEBUDAYAAN':
        return KDB + ' (Kebudayaan)'
    return KDB + ' (Pusat)'

LOW = re.compile(r'(?:^|[|/(\s])(?:SLTA|SMA|SMK|SMU|D-(?:I|II|III|IV)|S-1)\b')

def keep(f):
    """Kemdikbudristek: only formasi open to SLTA..S-1. Dosen and specialist formasi (S-2, S-3,
    spesialis only) are left out, as the user asked (14 Dec 2026)."""
    return f['ins'] != KDB or bool(LOW.search(norm(f['ped'])))

def short_lok(lok, ins):
    parts = [p.strip() for p in lok.split('|') if p.strip()]
    if parts and parts[0].upper().startswith(ins.upper()[:20]):
        parts = parts[1:]
    return ' · '.join(parts[-2:]) if parts else lok

class Dict:
    def __init__(self): self.list, self.idx = [], {}
    def add(self, k):
        if k not in self.idx:
            self.idx[k] = len(self.list); self.list.append(k)
        return self.idx[k]

FIELDS = ['ins', 'jab', 'lok', 'jf', 'q', 'ps', 'n', 'hadir', 'pg', 'pl', 'max',
          's', 'jr', 'sub', 'fail', 'y23', 'integ', 'skb']

def formasi_key(f):
    # The location and form type code cells can vary across PDF layouts.
    # A wrapped integration location can also pick up its quota from the adjacent cell.
    location = f['lok'].removeprefix(f"{f['kuota']} ")
    labels = (re.sub(r'[^\w]+', ' ', label.upper()).strip() for label in (location, f['jf']))
    return f['insK'], f['jabK'], *labels

def skb_summary(formasi):
    if formasi is None:
        return None
    scores, passed = [], []
    for r in formasi['rows']:
        if r['ket'] == 'TH' or re.search(r'-[UE]\d', r['ket']):
            continue
        score = r.get('skb')
        if isinstance(score, (int, float)) and 0 <= score <= 100:
            scores.append(score)
            if r['ket'].startswith('P/L'):
                passed.append(score)
    if not scores:
        return None
    return [len(scores), min(scores), max(scores), min(passed, default=None)]

def main(src, out, carry=None, carry_ins=(), integrasi=None):
    F = json.load(open(src))
    supplements = {}
    if integrasi:
        for f in json.load(open(integrasi)):
            key = formasi_key(f)
            if not f['integ'] or not all(key) or key in supplements:
                raise ValueError(f'Formasi integrasi tidak unik atau tidak lengkap: {key}')
            supplements[key] = f
    d = {k: Dict() for k in ('ins', 'jab', 'lok', 'jf', 'jur')}
    psets, pidx = [], {}
    rows = []
    F = [f for f in F if keep(f)]
    for f in F:
        integ = f['integ']
        supplement = supplements.pop(formasi_key(f), None) if integrasi and not integ else None
        if supplement and f['kuota'] != supplement['kuota']:
            raise ValueError(f'Kuota SKD dan integrasi berbeda: {formasi_key(f)}')
        skb = skb_summary(f if integ else supplement)
        rs = f['rows']
        pl = [r for r in rs if r['ket'].startswith('P/L')]
        if integ:
            # all are SKB participants; those moved in by optimalisasi (-U1, -E2, ...) competed for another
            # formasi, so their SKD score does not count towards this one's ambang
            ranked = [r for r in rs if isinstance(r['tot'], int) and not re.search(r'-[UE]\d', r['ket'])]
            pgpass = ranked
        else:
            pgpass = [r for r in rs if r['ket'] in ('P', 'P/L')]
            ranked = pgpass
        s = sorted((r['tot'] for r in ranked), reverse=True)
        hadir = sum(1 for r in rs if r['ket'] != 'TH')
        mx = max((r['tot'] for r in rs if isinstance(r['tot'], int)), default=None)
        # which passing grade the TL group failed (UMUM only; other jenis use other rules)
        fail = [0, 0, 0]
        if not integ and f['jf'] == 'UMUM':
            for r in rs:
                if r['ket'] == 'TL' and None not in (r['twk'], r['tiu'], r['tkp']):
                    fail[0] += r['twk'] < PG['twk']; fail[1] += r['tiu'] < PG['tiu']; fail[2] += r['tkp'] < PG['tkp']
        # weakest subtest scores among those who made it (SKB for SKD files, lulus akhir for BIN)
        sub = [min(r[k] for r in pl) if pl else None for k in ('twk', 'tiu', 'tkp')]
        # per jurusan of applicants: [jur, pelamar, lolos PG, P/L, hadir]
        # (integrasi files: pelamar = peserta SKB, P/L = lulus akhir, hadir = hadir SKB)
        jb = defaultdict(lambda: [0, 0, 0, 0])
        for r in rs:
            j = canon(peserta_jur(r['ped']), items(f['ped'])) if r['ped'] else '?'
            jb[j][0] += 1
            jb[j][1] += (r['ket'] in ('P', 'P/L')) or integ
            jb[j][2] += r['ket'].startswith('P/L')
            jb[j][3] += r['ket'] != 'TH'
        jr = sorted(([d['jur'].add(k), *v] for k, v in jb.items()), key=lambda x: (-x[3], -x[1]))
        its = tuple(sorted(d['jur'].add(i) for i in items(f['ped'])))
        if its not in pidx:
            pidx[its] = len(psets); psets.append(list(its))
        y23 = sum(1 for r in pl if r.get('th') == 2023)
        rows.append([
            d['ins'].add(split_ins(f)), d['jab'].add(f['jab']), d['lok'].add(short_lok(f['lok'], f['ins'])),
            d['jf'].add(f['jf']), f['kuota'], pidx[its],
            len(rs), hadir, len(pgpass) if not integ else None, len(pl), mx,
            s, jr, sub, fail, y23, 1 if integ else 0, skb,
        ])
    if supplements:
        raise ValueError(f'{len(supplements)} formasi integrasi tidak ditemukan di sumber SKD')
    if carry:
        old = json.load(open(carry))
        names = set(carry_ins) if carry_ins else set(old['dict']['ins']) - set(d['ins'].list)
        carry_rows(old, names, d, psets, pidx, rows)
    data = {
        'v': 1,
        'tahun': 2024,
        'pg': PG,
        'fields': FIELDS,
        'dict': {k: v.list for k, v in d.items()},
        'insShort': [SHORT.get(n, n) for n in d['ins'].list],
        'ins26': [INS26.get(n, n) for n in d['ins'].list],   # default: nama 2024 (instansi tidak membuka 2026)
        'psets': psets,
        'rows': rows,
    }
    json.dump(data, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(f"{len(rows)} formasi, {len(d['jur'].list)} jurusan, {len(psets)} set pendidikan")

def carry_rows(old, names, d, psets, pidx, rows):
    """Append rows of the given instansi from an earlier build, re-indexing its dictionaries."""
    F, O = old['fields'], old['dict']
    i = {k: F.index(k) for k in F}
    n0 = len(rows)
    for r in old['rows']:
        if O['ins'][r[i['ins']]] not in names:
            continue
        r = list(r)
        for k in ('ins', 'jab', 'lok', 'jf'):
            r[i[k]] = d[k].add(O[k][r[i[k]]])
        its = tuple(sorted(d['jur'].add(O['jur'][j]) for j in old['psets'][r[i['ps']]]))
        if its not in pidx:
            pidx[its] = len(psets); psets.append(list(its))
        r[i['ps']] = pidx[its]
        r[i['jr']] = [[d['jur'].add(O['jur'][x[0]]), *x[1:]] for x in r[i['jr']]]
        rows.append([r[i[k]] if k in i else None for k in FIELDS])
    print(f'carried {len(rows) - n0} formasi from {sorted(names)}')

if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('source')
    cli.add_argument('output')
    cli.add_argument('--carry', nargs='+', default=[])
    cli.add_argument('--integrasi')
    a = cli.parse_args()
    carry, *names = a.carry or [None]
    main(a.source, a.output, carry, names, a.integrasi)
