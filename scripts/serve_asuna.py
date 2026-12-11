#!/usr/bin/env python3
"""Serve the self-contained Asuna viewer on localhost (Python standard library only)."""
import argparse
import functools
import json
import sys
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from companion_api import CompanionAPI, load_config, public_config

ROOT = Path(__file__).resolve().parents[1]


class Handler(CompanionAPI, SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if self.path == '/api/config':
            if not self.api_allowed():
                self.api_json({'error': '只接受本机同源请求。'}, 403)
                return
            self.api_json(public_config(load_config()))
            return
        if self.path == '/health.json':
            body = json.dumps({'application': 'asuna-dongpen-preview', 'version': '0.2.0', 'conversation': True}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8935)
    parser.add_argument('--no-open', action='store_true')
    args = parser.parse_args()
    url = f'http://127.0.0.1:{args.port}/'
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), functools.partial(Handler, directory=str(ROOT/'viewer')))
    except OSError as error:
        try:
            with urllib.request.urlopen(url+'health.json', timeout=2) as response:
                existing = json.load(response)
            if existing.get('application') != 'asuna-dongpen-preview' or not existing.get('conversation'):
                raise RuntimeError('端口上的服务不是本项目')
        except Exception:
            print(f'端口 {args.port} 已被其他服务占用。可使用 --port 8936 启动。\n{error}', file=sys.stderr)
            return 1
        print(f'已运行：{url}')
        if not args.no_open:
            webbrowser.open(url)
        return 0
    print(f'亚丝娜预览：{url}\n保持此窗口打开；按 Ctrl+C 停止。', flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n预览服务已停止。')
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
