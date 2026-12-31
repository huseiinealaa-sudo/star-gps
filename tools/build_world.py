#!/usr/bin/env python3
"""يبني app/data/world.json: الدول والسواحل والبحيرات والأنهار والمدن الكبيرة بأسمائها العربية.

المصدر: Natural Earth 5.1 (ملكية عامة) من https://naturalearth.s3.amazonaws.com
حدود العراق مأخوذة من مخرجات build_iraq.py كي تتطابق الخريطتان. الدقة أعلى داخل نطاق الشرق الأوسط.
"""
import argparse, json, math, os
import shapefile, shapely
import shapely.geometry.polygon
from shapely.geometry import shape, box
from shapely.ops import unary_union, linemerge

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'app', 'data', 'world.json')
Q = 1e3                             # 0.001 درجة
REGION = box(28, 11, 64, 45)        # نطاق الدقة الأعلى حول العراق
TOL_IN, TOL_OUT = 0.008, 0.05       # تبسيط بالدرجات داخل النطاق وخارجه
GRID = 1e-5


def read(path):
    r = shapefile.Reader(path, encoding='utf-8')
    return [(rec.record.as_dict(), shape(rec.shape.__geo_interface__)) for rec in r.shapeRecords() if rec.shape.shapeType]


def parts(g, kind):
    if g.is_empty:
        return []
    if hasattr(g, 'geoms'):
        return [p for q in g.geoms for p in parts(q, kind)]
    return [g] if g.geom_type == kind else []


def encode(coords):
    out, px, py, last = [], 0, 0, None
    for x, y in coords:
        v = (round(x * Q), round(y * Q))
        if v == last:
            continue
        out += [v[0] - px, v[1] - py]
        px, py = v
        last = v
    return out


def simplify_line(line):
    return line.simplify(TOL_IN if REGION.intersects(line) else TOL_OUT, preserve_topology=False)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ne', required=True)
    ap.add_argument('--iraq', required=True, help='iraq_outline.json من build_iraq.py')
    a = ap.parse_args()
    P = lambda n: os.path.join(a.ne, n, n + '.shp')

    # 1) الدول: 10m داخل النطاق و50m خارجه، ثم تركيب حدود العراق الدقيقة
    iraq = shapely.set_precision(shape(json.load(open(a.iraq))), GRID)
    fine = {r['ADM0_A3']: (r, g) for r, g in read(P('ne_10m_admin_0_countries'))}
    rough = {r['ADM0_A3']: (r, g) for r, g in read(P('ne_50m_admin_0_countries'))}
    region = {k for k, (_, g) in fine.items() if g.intersects(REGION)}
    polys, info = [], []
    for k in sorted(set(fine) & region | (set(rough) - region)):
        r, g = (fine if k in region else rough)[k]
        polys.append(shapely.set_precision(g.buffer(0), GRID))
        info.append(r)
    ids = [r['ADM0_A3'] for r in info]
    q = ids.index('IRQ')
    sliver = [p for p in parts(polys[q].difference(iraq), 'Polygon')]
    polys[q] = iraq
    near = [i for i in range(len(polys)) if i != q and polys[i].distance(iraq) < 0.2]
    for i in near:
        polys[i] = polys[i].difference(iraq)
    for s in sliver:               # الشرائح الفاصلة تُضم إلى أقرب جار ملاصق
        i = max(near, key=lambda i: polys[i].boundary.intersection(s.boundary.buffer(1e-4)).length)
        polys[i] = unary_union([polys[i], s])

    # 2) تفكيك الحدود إلى أقواس مشتركة، فيُرسم كل حد مرة واحدة.
    # كل وجه من الشبكة المستوية يُنسب إلى دولة، ثم يُعرف جانبا كل قوس من قطعته الأولى بمطابقة تامة للإحداثيات.
    net = linemerge(shapely.unary_union([p.boundary for p in polys], grid_size=GRID))
    arcs = parts(net, 'LineString')
    faces = list(shapely.get_parts(shapely.polygonize(arcs)))
    tree = shapely.STRtree(polys)
    own = []
    for f in faces:
        pt = f.representative_point()
        hit = [i for i in tree.query(pt) if polys[i].covers(pt)]
        own.append(hit[0] if hit else -1)
    left = {}
    for k, f in enumerate(faces):
        f = shapely.geometry.polygon.orient(f, 1.0)
        for ring in (f.exterior, *f.interiors):
            c = list(ring.coords)
            for u, v in zip(c, c[1:]):
                left[u, v] = k
    # الفراغات الدقيقة بين دولتين (اختلاف المصدرين) تُضم إلى الجار الأطول حداً
    for k, f in enumerate(faces):
        if own[k] == -1 and f.area < 0.02:
            share = {}
            f = shapely.geometry.polygon.orient(f, 1.0)
            for ring in (f.exterior, *f.interiors):
                c = list(ring.coords)
                for u, v in zip(c, c[1:]):
                    o = own[left[v, u]] if (v, u) in left else -1
                    share[o] = share.get(o, 0) + math.dist(u, v)
            best = max(share, key=share.get)
            if best not in (-1, q) and share.get(-1, 0) < 0.05 * sum(share.values()):
                own[k] = best
    out_arcs, sides = [], []
    for l in arcs:
        u, v = l.coords[0], l.coords[1]
        s = [own[left[x]] if x in left else -1 for x in ((u, v), (v, u))]
        if s[0] == s[1]:
            continue
        sl = l if q in s else simplify_line(l)   # حدود العراق مبسطة سلفاً ولا تُمس
        if len(sl.coords) < 2 or (l.is_ring and len(sl.coords) < 4):
            if l.is_ring and shapely.Polygon(l).area < 0.002:
                continue                         # جزر صغيرة جداً
            sl = l
        out_arcs.append(sl)
        sides.append(s)

    countries = []
    arc_index = {i: [] for i in range(len(polys))}
    for j, s in enumerate(sides):
        for i in s:
            if i != -1:
                arc_index[i].append(j)
    for i, r in enumerate(info):
        if not arc_index[i]:
            continue
        countries.append(dict(i=i, a3=r['ADM0_A3'], ar=r['NAME_AR'], at=[round(r['LABEL_X'], 2), round(r['LABEL_Y'], 2)],
                              rank=int(r['LABELRANK']), arcs=arc_index[i]))
    remap = {c['i']: n for n, c in enumerate(countries)}

    # 3) البحيرات والأنهار
    inside = lambda g: g.intersects(REGION)
    lakes = [g for r, g in read(P('ne_10m_lakes')) if inside(g) and r['scalerank'] <= 8] + \
            [g for r, g in read(P('ne_50m_lakes')) if not inside(g) and r['scalerank'] <= 2]
    lake_rings = []
    for g in lakes:
        for p in parts(g.simplify(TOL_IN if inside(g) else TOL_OUT), 'Polygon'):
            if p.area > 0.002:
                lake_rings.append(encode(p.exterior.coords))
    rivers = [g for r, g in read(P('ne_10m_rivers_lake_centerlines')) if inside(g) and r['scalerank'] <= 7 and r['featurecla'] != 'Lake Centerline (Intermittent)'] + \
             [g for r, g in read(P('ne_50m_rivers_lake_centerlines')) if not inside(g) and r['scalerank'] <= 4]
    river_lines = []
    for g in rivers:
        for l in parts(g, 'LineString'):
            river_lines.append(encode(l.simplify(TOL_IN if inside(l) else TOL_OUT).coords))

    # 4) المدن: كل ما بلغ سكانه 100 ألف، والعواصم. مدن العراق تأتي من iraq.json
    cities = []
    code = {r['ADM0_A3']: n for n, r in ((remap[i], info[i]) for i in remap)}
    for r, g in read(P('ne_10m_populated_places')):
        if r['ADM0_A3'] == 'IRQ' or not r['NAME_AR']:
            continue
        cap = r['ADM0CAP'] == 1
        if (r['POP_MAX'] or 0) >= 100000 or cap:
            cities.append([r['NAME_AR'].strip(), round(r['LONGITUDE'], 3), round(r['LATITUDE'], 3), round((r['POP_MAX'] or 0) / 1000), 1 if cap else 0, code.get(r['ADM0_A3'], -1)])
    cities.sort(key=lambda c: -c[3])

    data = {
        'about': 'Made with Natural Earth 5.1 (public domain). Iraq outline: © OpenStreetMap contributors (ODbL 1.0)',
        'q': Q,
        'arcs': [encode(l.coords) for l in out_arcs],
        # نوع القوس: 0 ساحل، 1 حد بين دولتين، 2 حد العراق
        'kind': [2 if q in s else (0 if -1 in s else 1) for s in sides],
        'countries': [{k: c[k] for k in ('a3', 'ar', 'at', 'rank', 'arcs')} for c in countries],
        'lakes': lake_rings, 'rivers': river_lines, 'cities': cities,
    }
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
    print(f"{len(countries)} دولة، {len(out_arcs)} قوساً، {sum(len(x) for x in data['arcs'])//2} رأساً، {len(lake_rings)} بحيرة، "
          f"{len(river_lines)} نهراً، {len(cities)} مدينة، {os.path.getsize(OUT)/1024:.0f} كيلوبايت")
    iq = next(c for c in countries if c['a3'] == 'IRQ')
    nb = sorted({info[x]['NAME_AR'] for j in iq['arcs'] for x in sides[j] if x not in (q, -1)})
    print('جيران العراق في البيانات:', '، '.join(nb))


if __name__ == '__main__':
    main()
