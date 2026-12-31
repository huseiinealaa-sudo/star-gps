#!/usr/bin/env python3
"""صورة سماء بغداد بصيغة HEIC، ببنية صور الآيفون: البكسلات أفقية، والدوران في حاوية الملف (irot) وفي وسم EXIF معاً.

السماء من مولّد المشروع، والترميز من مكتبة libheif عبر pillow_heif. تُستعمل في اختبار المتصفحات.
  pip install pillow pillow_heif && python tests/reference/make_sky_heic.py
"""
import json, os, subprocess, tempfile
from PIL import Image
import pillow_heif

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
OUT = os.path.join(HERE, '..', 'fixtures', 'sky-baghdad.heic')
JS = """
import fs from 'node:fs';
import { prepareCatalog } from './app/core/solve.js';
import { renderSky } from './app/core/skygen.js';
import { accelFromUp, focalPx } from './app/core/camera.js';
import { buildTiff } from './app/core/exif-write.js';
const [dir] = process.argv.slice(1), cat = prepareCatalog(JSON.parse(fs.readFileSync('app/data/sky.json'))), W = 4032, H = 3024, f35 = 26;
const start = Date.UTC(2026, 11, 28, 18, 30, 15), exposure = 3, lat = 33.3152, lon = 44.3661;       // 21:30:15 بتوقيت بغداد
const img = renderSky({ W, H, cat, seed: 77, jd: (start + exposure * 500) / 86400000 + 2440587.5, lat, lon, alt: 80, az: 140, roll: 25, limit: 5, sigma: 2, level: 16, fwhm: 3, exposure, missing: .05, falseShare: .05,
  cam: { f: focalPx(f35, W, H) * 1.004, cx: W / 2 + 4, cy: H / 2 - 3, k1: .006, k2: -.003 }, gradient: [.2, -.3], vignette: .2, glows: [], hot: 5 });
fs.writeFileSync(dir + '/rgba', img.rgba);
fs.writeFileSync(dir + '/tiff', buildTiff({ model: 'iPhone 14', software: '18.1', orientation: 6, localMs: start + 3 * 3600000, offset: '+03:00', subsec: '000', exposure, iso: 1600, fnumber: 1.5, focal: 5.7, f35, lens: 'iPhone 14 back dual wide camera 5.7mm f/1.5', width: W, height: H, accel: accelFromUp(img.truth.up), gps: { lat: 33.3, lon: 44.4, acc: 8 } }));
"""

with tempfile.TemporaryDirectory() as d:
    subprocess.run(['node', '--input-type=module', '-e', JS, d], cwd=ROOT, check=True)
    im = Image.frombytes('RGBA', (4032, 3024), open(os.path.join(d, 'rgba'), 'rb').read()).convert('RGB')
    tiff = open(os.path.join(d, 'tiff'), 'rb').read()

# تنقل المكتبة قيمة وسم الاتجاه إلى حاوية الملف وتكتب الوسم 1، فيُعاد بعدها إلى 6 كما يكتبه الهاتف
pillow_heif.register_heif_opener()
im.save(OUT, format='HEIF', quality=40, exif=b'Exif\0\0' + tiff)
b = bytearray(open(OUT, 'rb').read())
at = b.index(b'MM\0*') + 8
n = int.from_bytes(b[at:at + 2], 'big')
for i in range(n):
    q = at + 2 + 12 * i
    if b[q:q + 2] == b'\x01\x12':
        b[q + 8:q + 10] = b'\0\x06'
open(OUT, 'wb').write(b)
print(json.dumps({'bytes': len(b)}))
