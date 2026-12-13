"""Offline daily voice tests. No real accounts, network services or microphone."""
import base64
import io
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch, MagicMock
from email.message import Message

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import companion_api as app
import studio_voice as voice


class DailyActions(unittest.TestCase):
    def test_all_30_captions_request_a_registered_motion(self):
        names = ('挥手 比耶 比心 点赞 没问题 指向一旁 请看 拉钩 敬礼 加油 '
                 '抚心 展开双臂 思考 拢头发 掩笑 伸懒腰 欠身致意 整理袖口 深呼吸 单手叉腰 '
                 '换重心 侧迈一步 脚尖轻点 向前迈步 轻踮脚 屈膝抬脚 原地走 后撤一步 脚踝绕环 看鞋尖')
        motions = app.GESTURE_NAMES.split('|')[3:]
        self.assertEqual(30, len(motions))
        observed = []
        for label in names.split():
            reply = app.demo_reply(label)
            self.assertTrue(reply.get('requested'), label)
            observed.append(reply['segments'][0]['gesture'])
        self.assertEqual(motions, observed)

    def test_negated_or_unrelated_requests(self):
        for message in ['不需要比心', '不要再挥手', '你怎么不挥手', '今天很难过', '禁止伸懒腰', '今天几点了']:
            self.assertFalse(app.demo_reply(message).get('requested'), message)

    def test_invalid_actions_are_discarded(self):
        for name in ['constructor', 'fetch', '../wave', None, 12, []]:
            result = app.normalize_reply({'segments':[{'text':'测试', 'emotion':'happy', 'gesture':name}]})
            self.assertEqual(result['segments'][0]['gesture'], 'none')


class PrivateConfig(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.local = Path(d.name)/'test'/'config.json'
        self.legacy = Path(d.name)/'old.json'
        self.key = 'example_only_91'
        self.cfg = dict(provider='openai', baseUrl=voice.OPENAI, model='test', apiKey=self.key)
        self.legacy.write_text(json.dumps(self.cfg))
        self.before = self.legacy.read_bytes()
        for obj,k,value in [(app,'CONFIG_PATH',self.local),(app,'LINKED_PROFILE',self.legacy)]:
            handle=patch.object(obj,k,value)
            handle.start()
            self.addCleanup(handle.stop)
    def tearDown(self):
        if self.legacy.exists():
            self.assertEqual(self.legacy.read_bytes(),self.before)
    def test_public_never_sends_secret(self):
        reply=app.public_config(app.load_config())
        self.assertTrue(reply['hasKey'])
        self.assertNotIn('apiKey',reply)
        self.assertNotIn(self.key, json.dumps(reply))
        self.assertFalse(self.local.exists())
    def test_save_preferences_with_no_duplicate_key(self):
        for blank in ['','  ', '\t']:
            request={**self.cfg,'apiKey':blank,'model':'mock-model','speechProvider':'realtime',
                    'voiceId':'marin','allowPaidSpeech':True}
            result=app.save_config(request)
            self.assertEqual(result['apiKey'], self.key)
            self.assertEqual(app.load_config()['apiKey'],self.key)
            self.assertTrue(json.loads(self.local.read_text())['linkedKey'])
            self.assertNotIn(self.key,self.local.read_text())
        self.legacy.unlink()
        self.assertFalse(app.load_config().get('apiKey'))
    def test_change_destination_detaches_key(self):
        result=app.save_config({**self.cfg,'apiKey':'','baseUrl':'https://example.invalid/v1'})
        self.assertFalse(result.get('apiKey'))
        self.assertFalse(app.load_config().get('apiKey'))
    def test_explicit_unlink(self):
        app.save_config({**self.cfg,'clearKey':True,'apiKey':''})
        self.assertFalse(app.load_config().get('apiKey'))
    def test_explicit_new_key(self):
        app.save_config({**self.cfg,'apiKey':'different-test-value'})
        self.assertEqual(app.load_config()['apiKey'],'different-test-value')
        self.assertNotIn('linkedKey',app.load_config())


class Speech(unittest.TestCase):
    cfg={'provider':'openai','baseUrl':voice.OPENAI,'apiKey':'example_not_a_real_key'}
    sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
    def test_reject_custom_endpoint(self):
        with self.assertRaises(voice.ServiceError):
            voice.credential({**self.cfg,'baseUrl':'https://example.invalid'})
    def test_multipart_transcription(self):
        for mime,raw in [('audio/webm',b'\x1aE\xdf\xa3'),('audio/mp4',b'0000ftyp'),
                     ('audio/wav',b'RIFF0000WAVE'),('audio/ogg',b'OggS')]:
            raw=raw+bytes(30)
            with patch.object(voice,'upstream',return_value={'text':' 还有四拍。 '}) as post:
                result=voice.transcribe(self.cfg,raw,mime)
                self.assertEqual(result,{'text':'还有四拍。'})
                cfg,route,data,content,timeout=post.call_args.args
                self.assertEqual(route,'/audio/transcriptions')
                self.assertIn(raw,data)
                self.assertIn(voice.ASR.encode(),data)
                self.assertIn(b'name="file"',data)
                self.assertIn('boundary=',content)
    def test_asr_rejects_invalid_bytes(self):
        for data in [b'',b'X'*26,b'OggS'+bytes(voice.MAX_AUDIO)]:
            with self.assertRaises(ValueError):voice.transcribe(self.cfg,data,'audio/webm')
    def test_sdp_session(self):
        response={'transport':{'type':'webrtc','sdp':self.sdp},'sensitive':'discard-me'}
        with patch.object(voice,'upstream',return_value=response) as post:
            self.assertEqual(voice.create_call(self.cfg,self.sdp),{'sdp':self.sdp})
            cfg,route,data,content,timeout=post.call_args.args
            self.assertEqual((route,content),('/live/sessions','application/json'))
            msg=json.loads(data)
            self.assertEqual(msg['session']['model'],voice.LIVE)
            self.assertEqual(msg['transport'],response['transport'])
            with self.assertRaises(ValueError):voice.create_call(self.cfg,self.sdp+'m=video 1\r\n')
            self.assertEqual(post.call_count,1)
    def test_audio_stream_and_disconnect(self):
        packet=base64.b64encode(bytes(range(80))).decode()
        sock=MagicMock()
        sock.getstatus.return_value=101
        sock.recv.side_effect=map(json.dumps,[{'type':'session.updated'},
            {'type':'response.output_audio.delta','delta':packet},
            {'type':'response.done','response':{'status':'completed'}}])
        module=types.SimpleNamespace(create_connection=MagicMock(return_value=sock))
        with patch.dict(sys.modules,websocket=module):
            chunks=list(voice.pcm_chunks(self.cfg,'你好，先从第一拍开始。','marin'))
        self.assertEqual(chunks,[{'pcm':packet},{'done':True}])
        sock.close.assert_called_once()
        self.assertTrue(module.create_connection.call_args.args[0].endswith(voice.REMOTE))
        messages=[json.loads(x.args[0]) for x in sock.send.call_args_list]
        self.assertEqual(messages[0]['session']['audio']['output']['format']['rate'],24000)
        self.assertEqual(messages[1]['response']['conversation'],'none')
        self.assertNotIn(self.cfg['apiKey'],json.dumps(messages))
    def test_audio_error_redaction(self):
        for code in ['invalid_api_key','insufficient_quota','rate_limit_exceeded','model_not_found','other']:
            e=voice.voice_error({'error':{'code':code,'message':self.cfg['apiKey']}})
            self.assertNotIn(self.cfg['apiKey'],json.dumps(e.response()))
    def test_no_consent_no_request(self):
        for path in ['speech','transcribe','live']:
            h=MagicMock(path='/api/studio/'+path)
            h.headers=Message();h.headers['Content-Length']='2';h.headers['Content-Type']='application/json'
            h.rfile=io.BytesIO(b'{}')
            with patch.object(voice,'load_config') as auth:
                voice.handle_studio_voice(h)
                auth.assert_not_called()
            self.assertEqual(h.api_json.call_args.args[-1],400)


if __name__=='__main__':unittest.main()
