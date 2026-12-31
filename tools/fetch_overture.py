#!/usr/bin/env python3
"""يجلب حدود العراق ومدنه من Overture Maps (تخزين عام دون حساب) إلى مجلد محلي.

  pip install pyarrow
  python tools/fetch_overture.py <مجلد الناتج>

لا ينزّل الملفات كاملة، بل مجموعات الصفوف التي تقع في نطاق العراق فقط. يحترم HTTPS_PROXY وSSL_CERT_FILE إن وُجدا.
"""
import os, sys
from urllib.parse import urlparse
import pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as fs, pyarrow.parquet as pq

RELEASE = '2026-12-16.0'
BOX = (38.7, 28.9, 48.9, 37.5)


def main(out):
    opt = {}
    if os.environ.get('HTTPS_PROXY'):
        u = urlparse(os.environ['HTTPS_PROXY'])
        opt['proxy_options'] = {'scheme': 'http', 'host': u.hostname, 'port': u.port}
    if os.environ.get('SSL_CERT_FILE'):
        opt['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', **opt)
    os.makedirs(out, exist_ok=True)
    for kind in ('division', 'division_area'):
        got = []
        for f in s3.get_file_info(fs.FileSelector(f'overturemaps-us-west-2/release/{RELEASE}/theme=divisions/type={kind}/')):
            p = pq.ParquetFile(s3.open_input_file(f.path))
            md = p.metadata
            col = {md.row_group(0).column(i).path_in_schema: i for i in range(md.num_columns)}
            for g in range(md.num_row_groups):
                def limits(n):
                    s = md.row_group(g).column(col[n]).statistics
                    return (s.min, s.max) if s and s.has_min_max else (-1e9, 1e9)
                if limits('bbox.xmax')[1] < BOX[0] or limits('bbox.xmin')[0] > BOX[2] or limits('bbox.ymax')[1] < BOX[1] or limits('bbox.ymin')[0] > BOX[3]:
                    continue
                if not pc.any(pc.equal(p.read_row_group(g, columns=['country'])['country'], 'IQ')).as_py():
                    continue
                t = p.read_row_group(g)
                got.append(t.filter(pc.equal(t['country'], 'IQ')))
        t = pa.concat_tables(got)
        pq.write_table(t, os.path.join(out, f'iq_{kind}.parquet'))
        print(kind, t.num_rows)


if __name__ == '__main__':
    main(sys.argv[1])
