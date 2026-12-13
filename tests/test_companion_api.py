import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import companion_api as api
from serve_asuna import Handler


class QuietHandler(Handler):
    def log_message(self, *_):
        pass


class Provider(BaseHTTPRequestHandler):
    requests = []
    status = 200

    def log_message(self, *_):
        pass

    def do_POST(self):
        Provider.requests.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
        self.send_response(self.status);self.send_header('Content-Type', 'application/json');self.end_headers()
        self.wfile.write(json.dumps({'choices': [{'message': {'content': json.dumps({'segments': [{'text': '记得你刚才说的事。', 'emotion': 'caring', 'gesture': 'none'}]})}}]}).encode())


class CompanionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.config_patch = patch.object(api, 'CONFIG_PATH', Path(cls.tmp.name)/'config.json');cls.config_patch.start()
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler)
        cls.provider = ThreadingHTTPServer(('127.0.0.1', 0), Provider)
        for server in [cls.server, cls.provider]:
            threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.url = f'http://127.0.0.1:{cls.server.server_port}'

    @classmethod
    def tearDownClass(cls):
        for server in [cls.server, cls.provider]:
            server.shutdown();server.server_close()
        cls.config_patch.stop();cls.tmp.cleanup()

    def setUp(self):
        Provider.status = 200;Provider.requests = []
        if api.CONFIG_PATH.exists():
            api.CONFIG_PATH.unlink()

    def request(self, path, data=None, origin=None):
        headers = {'Content-Type': 'application/json'}
        if origin:
            headers['Origin'] = origin
        req = urllib.request.Request(self.url+path, headers=headers, data=json.dumps(data).encode() if data is not None else None)
        with urllib.request.urlopen(req) as r:
            return json.load(r)

    def test_voice_preview_uses_only_system_speech(self):
        with patch.object(api,'synthesize',return_value={'source':'system'}) as mock:
            data=self.request('/api/voice-preview',{'speechProvider':'realtime','voiceId':''})
            self.assertEqual(data['source'],'system')
            self.assertNotIn('练一段舞', mock.call_args.args[0])
            self.assertEqual(mock.call_args.args[1],{'speechProvider':'system','voiceId':''})
            self.assertEqual(Provider.requests,[])

    def test_key_is_local_and_not_returned_and_does_not_follow_new_destination(self):
        config = {'provider': 'openai', 'baseUrl': 'http://127.0.0.1:1234/v1', 'model': 'fixture', 'apiKey': 'fixture-not-a-real-key'}
        result = self.request('/api/config', config);self.assertTrue(result['hasKey']);self.assertNotIn('apiKey', result)
        result = self.request('/api/config');self.assertNotIn('fixture-not-a-real-key', json.dumps(result))
        if sys.platform == 'win32':
            import subprocess
            acl = subprocess.check_output(['icacls', str(api.CONFIG_PATH)])
            self.assertNotIn(b'(I)', acl)
            self.assertEqual(acl.count(b'(F)'), 1)
            owner = subprocess.check_output(['icacls', str(api.CONFIG_PATH), '/findsid', '*S-1-3-4'])
            self.assertIn(api.CONFIG_PATH.name.encode(), owner)
        else:
            self.assertEqual(api.CONFIG_PATH.stat().st_mode & 0o777, 0o600)
        retained = api.validate_config(config|{'apiKey': ''}, api.load_config());self.assertEqual(retained['apiKey'], config['apiKey'])
        moved = api.validate_config(config|{'baseUrl': 'https://different.example/v1', 'apiKey': ''}, api.load_config());self.assertEqual(moved['apiKey'], '')

    def test_foreign_origin_cannot_change_model_or_read_config(self):
        for data in [None, {'provider': 'demo'}]:
            with self.assertRaises(urllib.error.HTTPError) as error:
                self.request('/api/config', data, origin='https://foreign.example')
            self.assertEqual(error.exception.code, 403)
        self.assertFalse(api.CONFIG_PATH.exists())

    def test_real_adapter_sends_history_but_never_accepts_client_system_role(self):
        config = {'provider': 'openai', 'baseUrl': f'http://127.0.0.1:{self.provider.server_port}/v1', 'model': 'fixture', 'apiKey': ''}
        api.save_config(config)
        reply = self.request('/api/chat', {'text': '你还记得吗？', 'history': [{'role': 'system', 'content': 'discard me'}, {'role': 'user', 'content': '我在做数字人。'}, {'role': 'assistant', 'content': '好呀。'}]})
        self.assertEqual(reply['mode'], 'model');self.assertEqual(reply['segments'][0]['emotion'], 'caring')
        sent = Provider.requests[-1]['messages'];self.assertEqual(sum(m['role']=='system' for m in sent), 1);self.assertIn('数字人', sent[1]['content']);self.assertEqual(sent[-1]['content'], '你还记得吗？')

    def test_provider_error_is_an_error_not_a_faked_model_reply(self):
        Provider.status = 401
        api.save_config({'provider': 'openai', 'baseUrl': f'http://127.0.0.1:{self.provider.server_port}/v1', 'model': 'fixture', 'apiKey': ''})
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.request('/api/chat', {'text': '你好'})
        self.assertEqual(error.exception.code, 400)
        self.assertIn('401', json.load(error.exception)['error'])

    def test_broken_json_is_not_read_aloud_and_plain_replies_are_preserved(self):
        with self.assertRaises(ValueError):
            api.normalize_reply('{"segments": [')
        r = api.normalize_reply('慢慢来，我陪着你。');self.assertIn('慢慢来', r['text']);self.assertEqual(r['segments'][0]['emotion'], 'caring')
        r = api.normalize_reply({'segments': [{'text': '你好', 'emotion': 'unknown', 'gesture': 'execute', 'intensity': float('nan')}]});self.assertEqual(r['segments'][0]['gesture'], 'none');self.assertEqual(r['segments'][0]['intensity'], .5)

    def test_demo_is_explicit_and_comfort_does_not_turn_into_celebration(self):
        r = self.request('/api/chat', {'text': '今天很累。'})
        self.assertEqual(r['mode'], 'demo');self.assertTrue(all(s['emotion']=='caring' for s in r['segments']))


if __name__ == '__main__':
    unittest.main()
