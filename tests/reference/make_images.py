#!/usr/bin/env python3
"""ملفات JPEG وHEIC صغيرة بترميز مكتبة Pillow وlibheif، أي بشيفرة مستقلة عن شيفرة التطبيق.

  pip install pillow pillow_heif && python tests/reference/make_images.py
"""
import os, struct
from PIL import Image
import pillow_heif

pillow_heif.register_heif_opener()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fixtures')


def apple_note(v, order='>'):
    """MakerNote من Apple مكتوب يدوياً: ترويسة 14 بايتاً ثم جدول وسوم إزاحاته منسوبة إلى أول الملاحظة"""
    n = 1 if v is None else 2
    data = 14 + 2 + 12 * n + 4
    b = b'Apple iOS\0\0\1' + (b'MM' if order == '>' else b'II') + struct.pack(order + 'H', n)
    b += struct.pack(order + 'HHIi', 1, 9, 1, 15)
    if v is not None:
        b += struct.pack(order + 'HHII', 8, 10, 3, data)
    b += struct.pack(order + 'I', 0)
    for x in v or ():
        b += struct.pack(order + 'ii', round(x * 100000), 100000)
    return b


def exif(accel=(0.1, -0.2, 0.97), offset='-04:30', note=True, when='2026:03:01 00:15:07', f35=26, orientation=6, order='>'):
    e = Image.Exif()
    e.endian = order                                  # Pillow يكتب بالترتيبين
    e[0x010f], e[0x0110], e[0x0112], e[0x0131] = 'Apple', 'iPhone 12', orientation, '17.5'
    x = e.get_ifd(0x8769)
    if when:
        x[0x9003] = x[0x9004] = when
        x[0x9291] = '500'
    if offset:
        x[0x9011] = offset
    x[0x829a], x[0x920a], x[0x8827] = 2.0, 4.2, 3200
    if f35:
        x[0xa405] = f35
    x[0xa434] = 'iPhone 12 back dual wide camera 4.2mm f/1.6'
    if note:
        x[0x927c] = apple_note(accel, order)
    g = e.get_ifd(0x8825)
    g[1], g[2], g[3], g[4] = 'S', (12.0, 30.0, 36.0), 'W', (70.0, 15.0, 0.0)
    return e


im = Image.linear_gradient('L').resize((96, 64)).convert('RGB')
im.save(os.path.join(OUT, 'pillow-be.jpg'), exif=exif())
im.save(os.path.join(OUT, 'pillow-le.jpg'), exif=exif(order='<', offset='+05:45'))
im.save(os.path.join(OUT, 'pillow-nonote.jpg'), exif=exif(note=False, offset=None))
im.save(os.path.join(OUT, 'pillow-noaccel.jpg'), exif=exif(accel=None))
im.save(os.path.join(OUT, 'pillow-stripped.jpg'))
im.save(os.path.join(OUT, 'pillow-full.heic'), exif=exif(orientation=1).tobytes(), quality=50)
im.save(os.path.join(OUT, 'pillow-stripped.heic'), quality=50)
print(*sorted(f for f in os.listdir(OUT) if f.startswith('pillow')), sep='\n')
