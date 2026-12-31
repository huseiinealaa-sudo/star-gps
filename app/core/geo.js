// جغرافيا: المسافات، وفك ترميز الخرائط، والبحث عن الدولة والمحافظة والقضاء وأقرب المدن.
import { DEG, wrap180 } from './vec.js';

export const EARTH_KM = 6371.0088;

/** المسافة على سطح الكرة بالكيلومترات، والإحداثيات بالدرجات */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const a = Math.sin((lat2 - lat1) * DEG / 2), b = Math.sin((lon2 - lon1) * DEG / 2);
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a * a + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * b * b)));
}

/** زاوية الاتجاه من النقطة الأولى إلى الثانية، بالدرجات من الشمال نحو الشرق */
export function bearing(lat1, lon1, lat2, lon2) {
  const d = (lon2 - lon1) * DEG, p1 = lat1 * DEG, p2 = lat2 * DEG;
  const b = Math.atan2(Math.sin(d) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(d)) / DEG;
  return (b + 360) % 360;
}

const EIGHT = ['شمال', 'شمال شرقي', 'شرق', 'جنوب شرقي', 'جنوب', 'جنوب غربي', 'غرب', 'شمال غربي'];
export const compassAr = (deg) => EIGHT[Math.round(deg / 45) % 8];

/** النقطة الواقعة على بعد x كم شرقاً وy كم شمالاً (تقريب مستوٍ كافٍ لمئات الكيلومترات) */
export function offset(lat, lon, xKm, yKm) {
  const d = Math.hypot(xKm, yKm) / EARTH_KM, b = Math.atan2(xKm, yKm), p = lat * DEG;
  const p2 = Math.asin(Math.max(-1, Math.min(1, Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b))));
  const l2 = lon * DEG + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(p2));
  return { lat: p2 / DEG, lon: wrap180(l2 / DEG) };
}

/** فك ترميز خط مخزن فروقاً صحيحة متتابعة */
export function decodeLine(flat, q) {
  const out = new Float64Array(flat.length);
  let x = 0, y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i]; y += flat[i + 1];
    out[i] = x / q; out[i + 1] = y / q;
  }
  return out;
}

function boundsOf(rings) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings) for (let i = 0; i < r.length; i += 2) {
    if (r[i] < b[0]) b[0] = r[i]; if (r[i] > b[2]) b[2] = r[i];
    if (r[i + 1] < b[1]) b[1] = r[i + 1]; if (r[i + 1] > b[3]) b[3] = r[i + 1];
  }
  return b;
}

/** هل تقع النقطة داخل المضلع (قاعدة الزوجي والفردي، فتُحسب الثقوب تلقائياً) */
export function inRings(shape, lon, lat) {
  const b = shape.bounds;
  if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) return false;
  let inside = false;
  for (const r of shape.rings) {
    const n = r.length;
    let x1 = r[n - 2], y1 = r[n - 1];
    for (let i = 0; i < n; i += 2) {
      const x2 = r[i], y2 = r[i + 1];
      if ((y1 > lat) !== (y2 > lat) && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
      x1 = x2; y1 = y2;
    }
  }
  return inside;
}

/** وصل أقواس الحدود المشتركة في حلقات مغلقة */
function stitch(arcs) {
  const rings = [], key = (a, i) => a[i] + ',' + a[i + 1], open = new Map();
  const left = new Set();
  for (const a of arcs) {
    if (key(a, 0) === key(a, a.length - 2)) { rings.push(a); continue; }
    left.add(a);
    for (const k of [key(a, 0), key(a, a.length - 2)]) { if (!open.has(k)) open.set(k, []); open.get(k).push(a); }
  }
  while (left.size) {
    const first = left.values().next().value;
    left.delete(first);
    const pts = Array.from(first), start = key(first, 0);
    let end = key(first, first.length - 2);
    while (end !== start) {
      const next = (open.get(end) || []).find((a) => left.has(a));
      if (!next) break;
      left.delete(next);
      const fwd = key(next, 0) === end, n = next.length;
      if (fwd) for (let i = 2; i < n; i++) pts.push(next[i]);
      else for (let i = n - 4; i >= 0; i -= 2) pts.push(next[i], next[i + 1]);
      end = fwd ? key(next, n - 2) : key(next, 0);
    }
    if (pts.length >= 6) rings.push(Float64Array.from(pts));
  }
  return rings;
}

/** يحوّل ملفي الخريطة إلى بنية جاهزة للبحث والرسم */
export function loadMaps(world, iraq) {
  const arcs = world.arcs.map((a) => decodeLine(a, world.q));
  const countries = world.countries.map((c) => {
    const rings = stitch(c.arcs.map((i) => arcs[i]));
    return { a3: c.a3, ar: c.ar, at: c.at, rank: c.rank, rings, bounds: boundsOf(rings) };
  });
  const area = (o) => { const rings = o.rings.map((r) => decodeLine(r, iraq.q)); return { ...o, rings, bounds: boundsOf(rings) }; };
  const gov = iraq.gov.map(area), dist = iraq.dist.map(area);
  const outline = area({ rings: iraq.outline });
  const iq = countries.findIndex((c) => c.a3 === 'IRQ');
  const cities = iraq.cities.map(([ar, lon, lat, rank, g, d]) => ({ ar, lon, lat, rank, g, d, c: iq }));
  // المدن الكبيرة: عالمياً ما بلغ 100 ألف نسمة، وفي العراق الرتب الثلاث الأولى
  const world_ = world.cities.map(([ar, lon, lat, pop, cap, c]) => ({ ar, lon, lat, pop, cap: cap === 1, c }));
  return {
    arcs: arcs.map((pts, i) => ({ pts, kind: world.kind[i], bounds: boundsOf([pts]) })),
    lakes: world.lakes.map((l) => { const rings = [decodeLine(l, world.q)]; return { rings, bounds: boundsOf(rings) }; }),
    rivers: world.rivers.map((l) => { const pts = decodeLine(l, world.q); return { pts, bounds: boundsOf([pts]) }; }),
    countries, iraqIndex: iq, outline, gov, dist, cities, worldCities: world_,
    big: [...cities.filter((c) => c.rank <= 3), ...world_],
  };
}

export const countryAt = (maps, lat, lon) => (inRings(maps.outline, lon, lat) ? maps.countries[maps.iraqIndex]
  : maps.countries.find((c) => c.a3 !== 'IRQ' && inRings(c, lon, lat)) || null);
export const govIndexAt = (maps, lat, lon) => (inRings(maps.outline, lon, lat) ? maps.gov.findIndex((g) => inRings(g, lon, lat)) : -1);
export const distIndexAt = (maps, lat, lon) => (inRings(maps.outline, lon, lat) ? maps.dist.findIndex((g) => inRings(g, lon, lat)) : -1);

/** أقرب مدينة كبيرة مع بعدها واتجاه الموقع منها */
export function nearestBigCity(maps, lat, lon) {
  let best = null, bd = Infinity;
  for (const c of maps.big) {
    if (Math.abs(c.lat - lat) * 111 > bd) continue;
    const d = distanceKm(lat, lon, c.lat, c.lon);
    if (d < bd) { bd = d; best = c; }
  }
  return best && { ...best, km: bd, country: maps.countries[best.c]?.ar || '', dir: compassAr(bearing(best.lat, best.lon, lat, lon)) };
}
