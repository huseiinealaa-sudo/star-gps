#!/usr/bin/env python3
"""يبني app/data/sky.json: النجوم حتى القدر 5.5، والأسماء العربية، وخطوط الكوكبات.

المصادر (لا تُحفظ في المستودع، بل يُحفظ الناتج فقط):
  --hyg   hygdata_v41.csv      https://github.com/astronexus/HYG-Database   (CC BY-SA 4.0)
  --d3c   مجلد data من d3-celestial 0.7.35  (npm)                            (BSD-3-Clause)
"""
import argparse, csv, json, math, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'app', 'data', 'sky.json')
MAG_LIMIT = 5.5

# أسماء الكوكبات العربية: الاسم المعتمد، منقح يدوياً (ملف d3-celestial يترجم Vela خطأً إلى «الشجاع»)
CON_AR = {
 'And':'المرأة المسلسلة','Ant':'مفرغة الهواء','Aps':'طائر الفردوس','Aqr':'الدلو','Aql':'العقاب','Ara':'المجمرة',
 'Ari':'الحمل','Aur':'ممسك الأعنّة','Boo':'العوّاء','Cae':'آلة النقاش','Cam':'الزرافة','Cnc':'السرطان','CVn':'السلوقيان',
 'CMa':'الكلب الأكبر','CMi':'الكلب الأصغر','Cap':'الجدي','Car':'القاعدة','Cas':'ذات الكرسي','Cen':'قنطورس','Cep':'الملتهب',
 'Cet':'قيطس','Cha':'الحرباء','Cir':'البركار','Col':'الحمامة','Com':'الهلبة','CrA':'الإكليل الجنوبي','CrB':'الإكليل الشمالي',
 'Crv':'الغراب','Crt':'الباطية','Cru':'صليب الجنوب','Cyg':'الدجاجة','Del':'الدلفين','Dor':'أبو سيف','Dra':'التنين',
 'Equ':'قطعة الفرس','Eri':'النهر','For':'الكور','Gem':'التوأمان','Gru':'الكركي','Her':'الجاثي','Hor':'الساعة','Hya':'الشجاع',
 'Hyi':'حية الماء','Ind':'الهندي','Lac':'العظاءة','Leo':'الأسد','LMi':'الأسد الأصغر','Lep':'الأرنب','Lib':'الميزان','Lup':'السبع',
 'Lyn':'الوشق','Lyr':'القيثارة','Men':'الجبل','Mic':'المجهر','Mon':'وحيد القرن','Mus':'الذبابة','Nor':'مربع النجار','Oct':'الثُّمن',
 'Oph':'الحوّاء','Ori':'الجبّار','Pav':'الطاووس','Peg':'الفرس الأعظم','Per':'حامل رأس الغول','Phe':'العنقاء','Pic':'آلة الرسام',
 'Psc':'الحوت','PsA':'الحوت الجنوبي','Pup':'الكوثل','Pyx':'بيت الإبرة','Ret':'الشبكة','Sge':'السهم','Sgr':'الرامي','Sco':'العقرب',
 'Scl':'معمل النحات','Sct':'الترس','Ser':'الحية','Sex':'السدس','Tau':'الثور','Tel':'المرقب','Tri':'المثلث','TrA':'المثلث الجنوبي',
 'Tuc':'الطوقان','UMa':'الدب الأكبر','UMi':'الدب الأصغر','Vel':'الشراع','Vir':'العذراء','Vol':'السمكة الطائرة','Vul':'الثعلب'}

# نجمان مزدوجان يفقدان رقم Hipparcos في HYG: يُدمج مكوّناهما في نجم واحد
MERGE = {('UMa', '53Xi  UMa'): '55203', ('Sco', 'Xi  Sco'): '78727'}


def unit(ra, de):
    a, d = math.radians(ra), math.radians(de)
    return math.cos(d) * math.cos(a), math.cos(d) * math.sin(a), math.sin(d)


def sep_deg(a, b):
    d = math.dist(a, b)
    return math.degrees(2 * math.asin(min(1, d / 2)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--hyg', required=True)
    ap.add_argument('--d3c', required=True)
    a = ap.parse_args()

    names = json.load(open(os.path.join(HERE, 'star_names_ar.json'), encoding='utf-8'))
    names.pop('_comment')

    stars, merged = [], {}
    for r in csv.DictReader(open(a.hyg, encoding='utf-8')):
        if not r['mag'] or r['proper'] == 'Sol':
            continue
        mag = float(r['mag'])
        if not r['hip']:
            key = (r['con'], r['bf'])
            if key in MERGE:
                merged.setdefault(key, []).append(r)
            continue
        if mag <= MAG_LIMIT:
            stars.append(dict(hip=int(r['hip']), ra=float(r['ra']) * 15, de=float(r['dec']), pr=float(r['pmra'] or 0),
                              pd=float(r['pmdec'] or 0), mag=mag, bv=float(r['ci'] or 0.6), con=r['con'],
                              bay=r['bayer'], fl=r['flam']))
    for key, rs in merged.items():
        mag = -2.5 * math.log10(sum(10 ** (-0.4 * float(r['mag'])) for r in rs))
        r = min(rs, key=lambda r: float(r['mag']))
        stars.append(dict(hip=int(MERGE[key]), ra=float(r['ra']) * 15, de=float(r['dec']), pr=float(r['pmra'] or 0),
                          pd=float(r['pmdec'] or 0), mag=round(mag, 2), bv=float(r['ci'] or 0.6), con=r['con'],
                          bay=r['bayer'], fl=r['flam']))
    stars.sort(key=lambda s: (s['mag'], s['hip']))
    cons = sorted(CON_AR)
    ci = {c: i for i, c in enumerate(cons)}
    ix = {s['hip']: i for i, s in enumerate(stars)}
    vec = [unit(s['ra'], s['de']) for s in stars]
    missing = [h for h in names if int(h) not in ix]
    assert not missing, f'أسماء بلا نجوم: {missing}'

    # خطوط الكوكبات: كل رأس يُربط بأقرب نجم في الفهرس ضمن 0.15 درجة، وإلا يبقى إحداثيات J2000
    geo = json.load(open(os.path.join(a.d3c, 'constellations.lines.json'), encoding='utf-8'))
    lab = {}
    for f in json.load(open(os.path.join(a.d3c, 'constellations.json'), encoding='utf-8'))['features']:
        lab.setdefault(f['id'], f['geometry']['coordinates'])
    lines, loose = {}, 0
    for f in geo['features']:
        for seg in f['geometry']['coordinates']:
            out = []
            for lon, lat in seg:
                v = unit(lon, lat)
                j = min(range(len(stars)), key=lambda k: math.dist(v, vec[k]))
                if sep_deg(v, vec[j]) < 0.15:
                    out.append(j)
                else:
                    loose += 1
                    out.append([round(lon % 360, 3), round(lat, 3)])
            lines.setdefault(f['id'], []).append(out)
    assert set(lines) == set(CON_AR), set(CON_AR) ^ set(lines)

    data = {
        'about': 'HYG 4.1 (CC BY-SA 4.0), epoch & equinox J2000; constellation lines: d3-celestial (BSD-3-Clause)',
        'n': len(stars),
        'hip': [s['hip'] for s in stars],
        'ra': [round(s['ra'], 5) for s in stars],
        'de': [round(s['de'], 5) for s in stars],
        'pmra': [round(s['pr'], 1) for s in stars],
        'pmde': [round(s['pd'], 1) for s in stars],
        'mag': [round(s['mag'], 2) for s in stars],
        'bv': [round(s['bv'], 2) for s in stars],
        'con': [ci.get(s['con'], -1) for s in stars],
        'bay': [s['bay'] for s in stars],
        'fl': [s['fl'] for s in stars],
        'names': {str(ix[int(h)]): n for h, n in sorted(names.items(), key=lambda kv: ix[int(kv[0])])},
        'cons': [{'id': c, 'ar': CON_AR[c], 'at': [round(lab[c][0] % 360, 2), round(lab[c][1], 2)], 'lines': lines[c]} for c in cons],
    }
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(stars)} نجماً، {len(names)} اسماً، {len(cons)} كوكبة، {loose} رأساً خارج الفهرس، '
          f'{os.path.getsize(OUT) / 1024:.0f} كيلوبايت')


if __name__ == '__main__':
    main()
