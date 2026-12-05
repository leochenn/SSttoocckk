"""只读提供原插件页面作视觉对照，不写入或更改插件文件。"""
import argparse
import io
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

parser = argparse.ArgumentParser()
parser.add_argument('directory')
parser.add_argument('--port', type=int, default=8767)
args = parser.parse_args()


class ReferenceHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.css': 'text/css'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def send_head(self):
        if self.path.split('?')[0] == '/modules/config.js':
            from pathlib import Path
            body = (Path(args.directory) / 'modules/config.js').read_bytes().replace(
                b'https://qt.gtimg.cn/q=', f'http://127.0.0.1:{args.port}/quotes?q='.encode())
            self.send_response(200)
            self.send_header('Content-Type', 'text/javascript')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            return io.BytesIO(body)
        if self.path.startswith('/quotes?'):
            lines = []
            for symbol, name, price in [('sh600036', '招商银行', '36'), ('sz000001', '平安银行', '12')]:
                fields = ['0'] * 34
                fields[1], fields[3], fields[4], fields[30], fields[32] = name, price, price, '20261205150000', '0'
                lines.append(f'v_{symbol}="' + '~'.join(fields) + '";')
            body = '\n'.join(lines).encode('gbk')
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            return io.BytesIO(body)
        # 不沿用旧 MIME 错误造成的浏览器 304 缓存。
        if self.headers.get('If-Modified-Since'):
            del self.headers['If-Modified-Since']
        return super().send_head()


ThreadingHTTPServer(('127.0.0.1', args.port), partial(ReferenceHandler, directory=args.directory)).serve_forever()
