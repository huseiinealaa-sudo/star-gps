#!/usr/bin/env python3
"""يبني app/data/iraq.json: محافظات العراق (19) وأقضيته ومدنه.

المصدر: Overture Maps divisions، إصدار 2026-12-16.0 (يُجلب بـ tools/fetch_overture.py):
  OpenStreetMap contributors (ODbL 1.0) و Esri Community Maps contributors (CC BY 4.0).
عدد سكان بعض المدن مكمَّل من Natural Earth (ملكية عامة)، ويستخدم للترتيب فقط.
"""
import argparse, collections, json, math, os, re
import pyarrow.parquet as pq
import shapely, shapefile
from shapely import wkb
from shapely.geometry import Point
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'app', 'data', 'iraq.json')
Q = 1e4            # دقة الإحداثيات: 0.0001 درجة (نحو 10 أمتار)
TOL = 0.004        # تبسيط الحدود: نحو 400 متر، مع بقاء الحدود المشتركة متطابقة
LETTERS = str.maketrans({'ک': 'ك', 'ی': 'ي', 'ە': 'ه', 'ھ': 'ه', 'ۆ': 'و', 'ێ': 'ي', 'ڕ': 'ر', 'ڵ': 'ل', 'گ': 'ك', 'چ': 'ج',
                         'پ': 'ب', 'ژ': 'ج', 'ڤ': 'ف', 'ـ': ''})


def norm(s):
    s = re.sub('[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]', '', s or '').translate(LETTERS)
    s = re.sub('[\u064b-\u0650\u0652]', '', s)
    return re.sub(r'\s+', ' ', s).strip()


def common(r):
    return dict(r['names']['common'] or [])


def arabic(r):
    return norm(common(r).get('ar') or r['names']['primary'])


def rings(g):
    out = []
    for p in (g.geoms if g.geom_type == 'MultiPolygon' else [g]):
        for ring in [p.exterior, *p.interiors]:
            q = []
            for x, y in ring.coords[:-1]:
                v = (round(x * Q), round(y * Q))
                if not q or q[-1] != v:
                    q.append(v)
            if len(q) >= 3:
                flat, px, py = [], 0, 0
                for x, y in q:
                    flat += [x - px, y - py]
                    px, py = x, y
                out.append(flat)
    return out


def label_point(g):
    p = max(g.geoms, key=lambda q: q.area) if g.geom_type == 'MultiPolygon' else g
    c = shapely.maximum_inscribed_circle(p).coords[0]
    return [round(c[0], 4), round(c[1], 4)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--overture', required=True)
    ap.add_argument('--places', required=True, help='ne_10m_populated_places.shp')
    a = ap.parse_args()
    fix = json.load(open(os.path.join(HERE, 'iraq_names.json'), encoding='utf-8'))
    areas = [r for r in pq.read_table(os.path.join(a.overture, 'iq_division_area.parquet')).to_pylist() if r['class'] == 'land']
    geo = lambda r: wkb.loads(r['geometry'])

    gov = [(re.sub('^محافظة ', '', arabic(r)), common(r)['en'], geo(r)) for r in areas if r['subtype'] == 'region']
    assert len(gov) == 19
    gov.sort(key=lambda g: g[0])

    dist = [(re.sub('^قضاء ', '', arabic(r)), geo(r)) for r in areas if r['subtype'] == 'county']
    dist = [(fix['districts'].get(n, n), g) for n, g in dist]
    # أسماء النواحي تتكرر بين المحافظات (مثل «السلام»)، فلا تُؤخذ إلا النواحي التي لا يغطيها قضاء في المصدر
    known = unary_union([g for _, g in dist])
    sub = {}
    for r in areas:
        if r['subtype'] == 'localadmin' and known.intersection(geo(r)).area < 0.5 * geo(r).area:
            assert common(r)['en'] not in sub, common(r)['en']
            sub[common(r)['en']] = geo(r)
    assert sorted(sub) == sorted(p for ps in fix['merge'].values() for p in ps), 'نواحٍ غير موزعة على أقضية'
    for name, parts in fix['merge'].items():
        dist.append((name, unary_union([sub[p] for p in parts])))

    # الفاو: جزء بحري خارج حدود المحافظة البرية يُقص
    land = unary_union([g for _, _, g in gov])
    grid = 1e-6
    names = [n for n, _ in dist]
    polys = [shapely.set_precision(g.intersection(land), grid) for _, g in dist]
    covered = unary_union(polys)
    print('تغطية الأقضية من مساحة العراق:', round(covered.area / land.area, 5))
    assert covered.area / land.area > 0.9995
    assert shapely.coverage_is_valid(polys), 'الحدود المشتركة غير متطابقة'
    simp = list(shapely.coverage_simplify(polys, TOL))

    owner = []
    for g in polys:
        k = max(range(19), key=lambda i: gov[i][2].intersection(g).area)
        assert gov[k][2].intersection(g).area / g.area > 0.99, 'قضاء موزع بين محافظتين'
        owner.append(k)
    gov_poly = [unary_union([simp[i] for i in range(len(simp)) if owner[i] == k]) for k in range(19)]
    for (n, _, g), s in zip(gov, gov_poly):
        d = g.symmetric_difference(s).area / g.area
        assert d < 0.03, (n, d)
    outline = unary_union(gov_poly)

    # المدن
    ne = [x.as_dict() for x in shapefile.Reader(a.places, encoding='utf-8').records()]
    ne = [x for x in ne if x['ADM0_A3'] == 'IRQ']
    cities = []
    for r in pq.read_table(os.path.join(a.overture, 'iq_division.parquet')).to_pylist():
        if r['subtype'] != 'locality' or r['class'] not in ('city', 'town', None):
            continue
        prim = r['names']['primary']
        if prim in fix['drop']:
            continue
        g = geo(r)
        name = fix['cities'].get(prim) or re.sub('^(مدينة|قضاء|ناحية) ', '', arabic(r))
        assert not re.search('[^\u0621-\u064a\u0651 ]', name), (name, prim)
        caps = {c['subtype'] for c in (r['capital_of_divisions'] or [])}
        pop = r['population'] or 0
        if not pop:
            near = [x for x in ne if math.hypot((x['LONGITUDE'] - g.x) * 0.84, x['LATITUDE'] - g.y) < 0.08]
            pop = max([x['POP_MAX'] for x in near if 'region' in caps or x['NAME_AR'] == name] or [0])
        rank = 1 if 'country' in caps else 2 if 'region' in caps else 3 if pop >= 100000 else \
            4 if (r['class'] == 'city' or pop >= 20000 or 'county' in caps) else 5
        cities.append(dict(n=name, x=g.x, y=g.y, pop=pop, rank=rank, prom=(r['cartography'] or {}).get('prominence') or 0))
    cities.sort(key=lambda c: (c['rank'], -c['pop'], -c['prom'], c['n']))
    uniq = []
    for c in cities:   # المكررات بالاسم نفسه ضمن 6 كم: يبقى الأعلى رتبة
        if not any(u['n'] == c['n'] and math.hypot((u['x'] - c['x']) * 93, (u['y'] - c['y']) * 111) < 6 for u in uniq):
            uniq.append(c)
    cities = uniq

    def inside(polys_, c):
        p = Point(c['x'], c['y'])
        k = min(range(len(polys_)), key=lambda i: polys_[i].distance(p))
        assert polys_[k].distance(p) < 0.02, c
        return k
    for c in cities:
        c['g'], c['d'] = inside(gov_poly, c), inside(simp, c)
    cap = [next((i for i, c in enumerate(cities) if c['rank'] <= 2 and c['g'] == k), -1) for k in range(19)]
    assert all(i >= 0 for i in cap), cap

    data = {
        'about': 'Overture Maps divisions 2026-12-16.0: © OpenStreetMap contributors (ODbL 1.0), Esri Community Maps contributors (CC BY 4.0)',
        'q': Q,
        'gov': [{'ar': fix['governorates'].get(n, n), 'en': e.replace(' Governorate', ''), 'at': label_point(g), 'cap': cap[i], 'rings': rings(g)}
                for i, ((n, e, _), g) in enumerate(zip(gov, gov_poly))],
        'dist': [{'ar': n, 'g': owner[i], 'at': label_point(g), 'rings': rings(g)} for i, (n, g) in enumerate(zip(names, simp))],
        'outline': rings(outline),
        # [الاسم، خط الطول، خط العرض، الرتبة 1-5، المحافظة، القضاء]
        'cities': [[c['n'], round(c['x'], 4), round(c['y'], 4), c['rank'], c['g'], c['d']] for c in cities],
    }
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
    print(f"{len(gov)} محافظة، {len(dist)} قضاءً، {len(cities)} مدينة، {os.path.getsize(OUT)/1024:.0f} كيلوبايت")
    print('الرتب', collections.Counter(c['rank'] for c in cities))
    for k, (n, _, _) in enumerate(gov):
        print(f"  {n} | المركز: {cities[cap[k]]['n']} | الأقضية: {'، '.join(names[i] for i in range(len(names)) if owner[i]==k)}")
    json.dump(shapely.geometry.mapping(outline), open(os.path.join(a.overture, 'iraq_outline.json'), 'w'))


if __name__ == '__main__':
    main()
