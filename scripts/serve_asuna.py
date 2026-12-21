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
import companion_api
from studio_voice import handle_studio_voice
from companion_api import CompanionAPI, load_config, public_config

ROOT = Path(__file__).resolve().parents[1]
VERSION = '0.25.1'
ATELIER = '?scene=atelier&look=celeste&view=bust&panel=body&focus=1'
CHAT = '?scene=atelier&look=celeste&view=bust&focus=0&panel=closed'


class PreviewServer(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR can put two viewers on the same address.
    # Let the existing health check handle a second launch instead.
    allow_reuse_address = sys.platform != 'win32'
    # A new stage can request dozens of atlas regions in a short burst.
    request_queue_size = 64


class Handler(CompanionAPI, SimpleHTTPRequestHandler):
    # Reuse a small pool of sockets for the many PNG layers. POSTs never
    # keep a connection alive after an early return or rejected body.
    protocol_version = 'HTTP/1.1'
    timeout = 16
    disable_nagle_algorithm = True

    # Do not inherit text/plain for ES modules from the Windows registry.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json'}

    def end_headers(self):
        if self.command == 'POST':
            self.send_header('Connection', 'close')
            self.close_connection = True
        self.send_header('Cache-Control', 'no-cache' if self.path.startswith('/assets/') else 'no-store')
        super().end_headers()

    def do_POST(self):
        if self.path == '/api/studio/local-transcribe':
            from local_asr import handle_local_asr
            handle_local_asr(self)
            return
        if self.path.startswith('/api/studio/'):
            return handle_studio_voice(self)
        return super().do_POST()

    def do_GET(self):
        if self.path in ('/api/song','/api/song/demo'):
            if (not self.api_allowed() or self.headers.get('X-Daily-Player') != 'song'
                    or self.headers.get('Sec-Fetch-Site') in {'cross-site','same-site'}):
                self.api_json({'error':'仅本机同源可用。'},403)
                return
            from render_song import describe, load_sample
            try:
                self.api_json(describe() if self.path == '/api/song' else load_sample())
            except (OSError, ValueError):
                self.api_json({'error':'未找到本机短歌。'},404)
            return
        if self.path == '/api/role-sample':
            if not self.api_allowed() or self.headers.get('Sec-Fetch-Site') in {'cross-site','same-site'}:
                self.api_json({'error':'仅本机同源可用。'},403)
                return
            from role_voice import sample_name
            path = sample_name(self.headers.get('X-Role-Voice'), self.headers.get('X-Role-Level'))
            if not path or not path.is_file() or path.stat().st_size>1440000:
                self.api_json({'error':'未找到试音。'},404)
                return
            body = path.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type','application/octet-stream')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path in ('/api/round', '/api/round.wav'):
            if (not self.api_allowed() or self.headers.get('X-Daily-Player') != 'round'
                    or self.headers.get('Sec-Fetch-Site') in {'cross-site','same-site'}):
                self.api_json({'error':'仅本机同源可用。'},403)
                return
            from role_voice import ROOT as models
            track = models / 'round' / 'round.wav'
            cues = track.with_suffix('.json')
            try:
                if not (track.is_file() and cues.is_file() and 0 < track.stat().st_size < 2000000
                        and 0 < cues.stat().st_size < 200000):
                    raise ValueError()
                if self.path == '/api/round':
                    self.api_json({'ready': True, 'marks': json.loads(cues.read_text('utf8'))})
                else:
                    body = track.read_bytes()
                    self.send_response(200)
                    self.send_header('Content-Type','audio/wav')
                    self.send_header('Content-Length',str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
            except (ValueError, OSError):
                self.api_json({'ready': False}, 200 if self.path == '/api/round' else 404)
            return
        if self.path == '/api/qq-timeline':
            if (not self.api_allowed() or self.headers.get('X-Daily-Player') != 'timeline'
                    or self.headers.get('Sec-Fetch-Site') in {'cross-site','same-site'}):
                self.api_json({'error':'仅本机同源可用。'},403)
                return
            from qq_timeline import sample
            self.api_json(sample())
            return
        if self.path == '/api/local-asr':
            if not self.api_allowed() or self.headers.get('Sec-Fetch-Site') in {'cross-site','same-site'}:
                self.api_json({'error':'仅本机同源可用。'},403)
                return
            from local_asr import local_status
            self.api_json(local_status())
            return
        if self.path == '/api/config':
            if not self.api_allowed():
                self.api_json({'error': '只接受本机同源请求。'}, 403)
                return
            self.api_json(public_config(load_config()))
            return
        if self.path == '/health.json':
            body = json.dumps({'application': 'asuna-dongpen-preview', 'version': VERSION, 'daily': True, 'conversation': True, 'fullBody': True}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8937)
    parser.add_argument('--link-companion', action='store_true',
                        help='Read the sibling full-body viewer OpenAI profile without copying its key')
    parser.add_argument('--no-open', action='store_true')
    entrypoint = parser.add_mutually_exclusive_group()
    entrypoint.add_argument('--atelier', action='store_true',
                            help='Start in the atelier with the cardigan, bust camera and daily actions')
    entrypoint.add_argument('--chat', action='store_true',
                            help='Open daily chat and the local voice preview in the atelier')
    args = parser.parse_args()
    if args.link_companion:
        companion_api.LINKED_PROFILE = ROOT.parent / 'live2d-companion' / '.local' / 'config.json'
    url = f'http://127.0.0.1:{args.port}/'
    entry = url + (ATELIER if args.atelier else CHAT if args.chat else '')
    try:
        server = PreviewServer(('127.0.0.1', args.port), functools.partial(Handler, directory=str(ROOT/'viewer')))
    except OSError as error:
        try:
            with urllib.request.urlopen(url+'health.json', timeout=2) as response:
                existing = json.load(response)
            if (existing.get('application') != 'asuna-dongpen-preview'
                    or existing.get('version') != VERSION
                    or not existing.get('conversation') or not existing.get('daily')):
                raise RuntimeError('端口上的服务未加载日常版')
        except Exception:
            print(f'端口 {args.port} 有其他服务或旧版本。可使用 --port 8938 启动。\n{error}', file=sys.stderr)
            return 1
        print(f'已运行：{url}')
        if not args.no_open:
            webbrowser.open(entry)
        return 0
    print(f'Live2D 日常版 {VERSION}  {url}\n保持窗口打开。按 Ctrl+C 停止。', flush=True)
    if not args.no_open:
        webbrowser.open(entry)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n预览服务已停止。')
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
