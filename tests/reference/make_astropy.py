#!/usr/bin/env python3
"""يولّد tests/fixtures/astropy.json: قيم مرجعية مستقلة من astropy لمقارنة شيفرة التطبيق بها.

التشغيل (اختياري، فالناتج محفوظ في المستودع):
  pip install astropy numpy && python tests/reference/make_astropy.py
"""
import json, os, sys
import numpy as np
import astropy, erfa
import astropy.units as u
from astropy.coordinates import AltAz, EarthLocation, SkyCoord, TETE, get_body, solar_system_ephemeris
from astropy.time import Time
from astropy.utils import iers

iers.conf.auto_download = False
HERE = os.path.dirname(os.path.abspath(__file__))
sky = json.load(open(os.path.join(HERE, '..', '..', 'app', 'data', 'sky.json'), encoding='utf-8'))
rng = np.random.default_rng(20260101)
N = 50

ra, de = np.array(sky['ra']), np.array(sky['de'])
pr, pd, mag = np.array(sky['pmra']), np.array(sky['pmde']), np.array(sky['mag'])
stars = SkyCoord(ra * u.deg, de * u.deg, pm_ra_cosdec=pr * u.mas / u.yr, pm_dec=pd * u.mas / u.yr,
                 distance=np.full(len(ra), 1e4) * u.pc, radial_velocity=np.zeros(len(ra)) * u.km / u.s, obstime=Time('J2000'), frame='icrs')

t0, t1 = Time('2010-01-01').unix, Time('2027-11-01').unix
cases = []
for k in range(N):
    t = Time(round(rng.uniform(t0, t1)), format='unix')
    lat = float(np.degrees(np.arcsin(rng.uniform(np.sin(np.radians(-70)), np.sin(np.radians(75))))))
    lon = float(rng.uniform(-180, 180))
    if k % 5 == 0:                       # خُمس الحالات داخل العراق ومحيطه
        lat, lon = float(rng.uniform(29, 37.5)), float(rng.uniform(38.8, 48.6))
    lat, lon = round(lat, 5), round(lon, 5)
    loc = EarthLocation.from_geodetic(lon * u.deg, lat * u.deg, 0 * u.m)
    now = stars.apply_space_motion(new_obstime=t)
    airless = AltAz(obstime=t, location=loc, pressure=0 * u.hPa)
    air = AltAz(obstime=t, location=loc, pressure=1010 * u.hPa, temperature=10 * u.deg_C, relative_humidity=0, obswl=0.55 * u.micron)
    a0, a1 = now.transform_to(airless), now.transform_to(air)
    zen = SkyCoord(alt=90 * u.deg, az=0 * u.deg, frame=airless).transform_to(TETE(obstime=t, location=loc))
    up = np.flatnonzero((a0.alt.deg > 10) & (mag < 4.5))
    pick = rng.choice(up, 12, replace=False)
    with solar_system_ephemeris.set('builtin'):
        bodies = {b: get_body(b, t, loc).transform_to(TETE(obstime=t, location=loc)) for b in ('mercury', 'venus', 'mars', 'jupiter', 'saturn', 'sun', 'moon')}

    # حقل نجوم كامل كما تراه كاميرا مثالية: الاتجاه والإسقاط محسوبان هنا بـ numpy وastropy وحدهما
    f35 = float(rng.uniform(24, 28))
    W, H = 4032, 3024
    fpx = f35 * np.hypot(W, H) / np.hypot(36, 24)
    alt, az, roll = np.radians(rng.uniform(42, 88)), rng.uniform(0, 2 * np.pi), rng.uniform(0, 2 * np.pi)
    fwd = np.array([np.cos(alt) * np.sin(az), np.cos(alt) * np.cos(az), np.sin(alt)])   # شرق، شمال، أعلى
    side = np.cross(fwd, [0, 0, 1.0]); side /= np.linalg.norm(side)
    down = np.cross(fwd, side)
    x = np.cos(roll) * side + np.sin(roll) * down
    y = np.cross(fwd, x)
    al, azs = a1.alt.rad, a1.az.rad
    d = np.stack([np.cos(al) * np.sin(azs), np.cos(al) * np.cos(azs), np.sin(al)])
    X, Y, Z = x @ d, y @ d, fwd @ d
    with np.errstate(divide='ignore', invalid='ignore'):
        px, py = W / 2 + fpx * X / Z, H / 2 + fpx * Y / Z
    ok = (Z > 0.1) & (px > 0) & (px < W) & (py > 0) & (py < H) & (a0.alt.deg > 5) & (mag < 4.3)
    order = np.flatnonzero(ok)[np.argsort(mag[ok])][:60]
    upv = np.array([0, 0, 1.0])
    cases.append(dict(
        utc=int(round(t.unix * 1000)), lat=lat, lon=lon,
        gast=float(t.sidereal_time('apparent', 'greenwich').deg),
        zen=[float(zen.ra.deg), float(zen.dec.deg)],
        stars=[[int(i), round(float(a0.az.deg[i]), 6), round(float(a0.alt.deg[i]), 6), round(float(a1.alt.deg[i]), 6)] for i in pick],
        bodies={b: [round(float(c.ra.deg), 4), round(float(c.dec.deg), 4)] for b, c in bodies.items()},
        field=dict(w=W, h=H, f35=round(f35, 4), up=[float(x @ upv), float(y @ upv), float(fwd @ upv)],
                   pts=[[int(i), round(float(px[i]), 3), round(float(py[i]), 3)] for i in order])))

out = dict(about=f'astropy {astropy.__version__}, erfa {erfa.__version__}, numpy {np.__version__}; refraction: 1010 hPa, 10 C, 0.55 um', cases=cases)
path = os.path.join(HERE, '..', 'fixtures', 'astropy.json')
json.dump(out, open(path, 'w'), separators=(',', ':'))
print(len(cases), 'حالة،', os.path.getsize(path) // 1024, 'كيلوبايت')
