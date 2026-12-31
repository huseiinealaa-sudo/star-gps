#!/usr/bin/env python3
"""يستخرج ترويسات صور iPhone حقيقية من مستودع ianare/exif-samples (CC BY-SA 4.0) لاختبار قارئ البيانات.

يُحذف من كل ملف: البكسلات، وإحداثيات GPS (تُصفَّر). التشغيل:
  python tests/reference/make_headers.py <مسار exif-samples>
"""
import os, re, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'fixtures')


def blank_gps(b, tiff):
    """يصفّر قيم جدول GPS في مكانها، فيبقى الملف سليم البنية"""
    e = '<' if b[tiff:tiff + 2] == b'II' else '>'
    u16 = lambda p: struct.unpack_from(e + 'H', b, p)[0]
    u32 = lambda p: struct.unpack_from(e + 'I', b, p)[0]
    size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]
    p = tiff + u32(tiff + 4)
    for i in range(u16(p)):
        q = p + 2 + 12 * i
        if u16(q) == 0x8825:
            g = tiff + u32(q + 8)
            for k in range(u16(g)):
                r = g + 2 + 12 * k
                n = size[u16(r + 2)] * u32(r + 4)
                at = r + 8 if n <= 4 else tiff + u32(r + 8)
                b[at:at + n] = bytes(n)
            b[q:q + 2] = struct.pack(e + 'H', 0xfffe)      # ويُلغى المؤشر نفسه
    return b


def cut_heic(path, name):
    b = bytearray(open(path, 'rb').read())
    t = re.search(rb'Exif\0\0(MM\0\*|II\*\0)', b).start() + 6
    blank_gps(b, t)
    end = min(len(b), t + 6000)                            # الكتلة كلها أقصر من ذلك
    open(os.path.join(OUT, name), 'wb').write(b[:end])
    print(name, end)


def cut_jpeg(path, name):
    b = bytearray(open(path, 'rb').read())
    p, out = 2, bytearray(b[:2])
    while b[p] == 0xff and b[p + 1] != 0xda:
        n = 2 + struct.unpack_from('>H', b, p + 2)[0]
        seg = bytearray(b[p:p + n])
        if seg[1] == 0xe1 and seg[4:8] == b'Exif':
            blank_gps(seg, 10)
            out += seg
        elif 0xc0 <= seg[1] <= 0xc2:
            out += seg
        p += n
    open(os.path.join(OUT, name), 'wb').write(out + b'\xff\xd9')
    print(name, len(out))


if __name__ == '__main__':
    root = sys.argv[1]
    cut_heic(os.path.join(root, 'heic/mobile/iphone_13_pro_max.HEIC'), 'iphone13-portrait.heic')
    cut_heic(os.path.join(root, 'heic/IMG_5195.HEIC'), 'iphone11-edited.heic')
    cut_jpeg(os.path.join(root, 'heic/IMG_5250.jpeg'), 'iphone11-landscape.jpg')
    cut_jpeg(os.path.join(root, 'jpg/hdr/iphone_hdr_YES.jpg'), 'iphone6-upward.jpg')
