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
    def test_offline_and_plain_text_moods(self):
        cases = json.loads((ROOT/'tests/voice-phrases.json').read_text('utf8'))
        for phrase, feeling in cases:
            with self.subTest(phrase=phrase):
                self.assertEqual(app.demo_reply(phrase)['segments'][0]['emotion'], feeling)
                reply = app.normalize_reply(phrase)['segments'][0]
                self.assertEqual(reply['emotion'], feeling)
                self.assertEqual(reply['text'], phrase)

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
    def test_asr_options_and_model_id_boundaries(self):
        with patch.object(voice, 'upstream', return_value={'text':'好'}) as post:
            voice.transcribe(dict(self.cfg, asrModel='test-zh', asrLanguage='zh'), b'OggS'+bytes(40),'audio/ogg')
            raw = post.call_args.args[2]
            self.assertIn(b'name="language"\r\n\r\nzh\r\n', raw)
            self.assertIn(b'name="model"\r\n\r\ntest-zh\r\n', raw)
        for k,v in [('asrLanguage','zh\r\nfoo'),('asrModel','https://invalid.test'),('ttsModel','x?key=x'),
                    ('pace','custom prompt'),('buffering','none'),('renderScale',23)]:
            with self.assertRaises(ValueError):
                voice.speech_preferences({k:v})

    def test_voice_preferences_saved_and_applied(self):
        cfg = dict(self.cfg,model='test',speechProvider='realtime',voiceId='shimmer',allowPaidSpeech=True,
                   ttsModel='gpt-realtime-2.1',narration='soft',pace='quick',asrLanguage='zh',
                   buffering='smooth',renderScale='light')
        saved = app.validate_config(cfg,{})
        public = app.public_config(saved)
        self.assertNotIn('apiKey',public)
        for k in ('voiceId','ttsModel','narration','pace','asrLanguage','buffering','renderScale'):
            self.assertEqual(public[k],cfg[k])
        ws,sock=self.stream_fixture()
        list(voice.pcm_chunks(saved,self.batch,saved['voiceId']))
        self.assertTrue(ws.create_connection.call_args.args[0].endswith('model=gpt-realtime-2.1'))
        self.assertEqual(json.loads(sock.send.call_args_list[0].args[0])['session']['audio']['output']['voice'],'shimmer')
        delivery=json.loads(sock.send.call_args_list[1].args[0])['response']['instructions']
        self.assertIn('轻声',delivery)
        self.assertIn('语速稍快',delivery)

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

    def test_validate_entire_batch_before_connecting(self):
        bad = [[], None, {'text': 'a'}, [{'text':'a'}] * 7, [{'text':'a'}, {'text':42}],
               [{'text':'a'*351}], [{'text':'句'*301}]*6, ['台词'], [{'text':' '}]]
        with patch.object(voice, 'credential') as credential:
            for value in bad:
                with self.subTest(value=type(value).__name__), self.assertRaises(ValueError):
                    list(voice.pcm_chunks(self.cfg, value, 'marin'))
            credential.assert_not_called()
        self.assertEqual(voice.speech_lines([{'text':'  你好 ', 'emotion': ['bad']}]), [('你好','')])

    def stream_fixture(self):
        self.packet = base64.b64encode(bytes(960)).decode('ascii')
        sock = MagicMock()
        sock.getstatus.return_value = 101
        response = [{'type':'response.output_audio.delta', 'delta':self.packet},
                    {'type':'response.done', 'response':{'status':'completed'}}]
        sock.recv.side_effect = map(json.dumps, [{'type':'session.updated'}]+response*2)
        ws = types.SimpleNamespace(create_connection=MagicMock(return_value=sock))
        hook = patch.dict(sys.modules, websocket=ws)
        hook.start()
        self.addCleanup(hook.stop)
        self.batch = [{'text':'好消息！', 'emotion':'happy'}, {'text':'想听吗？', 'emotion':'curious'}]
        return ws, sock

    def test_one_reply_reuses_a_socket_without_sharing_the_previous_line(self):
        ws, sock = self.stream_fixture()
        result = list(voice.pcm_chunks(self.cfg, self.batch, 'marin'))
        self.assertEqual(result, [{'pcm':self.packet,'segment':0}, {'endSegment':0},
                                  {'pcm':self.packet,'segment':1}, {'endSegment':1}, {'done':True}])
        ws.create_connection.assert_called_once()
        sock.close.assert_called_once()
        a, b = [json.loads(x.args[0])['response'] for x in sock.send.call_args_list[1:]]
        self.assertEqual(a['conversation'], 'none')
        self.assertEqual(b['conversation'], 'none')
        self.assertNotEqual(a['instructions'], b['instructions'])
        self.assertNotIn('好消息', json.dumps(b, ensure_ascii=False))
        self.assertEqual(b['input'][0]['content'][0]['text'], self.batch[1]['text'])

    def test_untrusted_style_cannot_append_instructions(self):
        _, sock = self.stream_fixture()
        self.batch[0]['emotion'] = 'injected direction'
        list(voice.pcm_chunks(self.cfg, self.batch, 'coral'))
        self.assertNotIn('injected direction', str(sock.send.call_args_list))

    def test_abandoned_reply_does_not_start_the_next_line(self):
        _, sock = self.stream_fixture()
        check = MagicMock(side_effect=[True,False])
        partial = list(voice.pcm_chunks(self.cfg, self.batch, 'marin', check))
        self.assertEqual(partial, [{'pcm':self.packet,'segment':0}, {'endSegment':0}])
        self.assertEqual(sock.send.call_count, 2)
        sock.close.assert_called_once()

    def test_dialogue_overlaps_handshake_but_never_sends_the_prompt_to_the_voice(self):
        import threading
        ws, sock = self.stream_fixture()
        opening = threading.Event()
        replying = threading.Event()
        def connect(*args, **kwargs):
            opening.set()
            if not replying.wait(2):
                raise AssertionError('no overlap')
            return sock
        ws.create_connection.side_effect = connect
        def model(config, history, text):
            self.assertTrue(opening.wait(2))
            self.assertEqual(history, [{'role':'user', 'content':'earlier'}])
            self.assertEqual(text, 'my question')
            replying.set()
            return {'mode':'model','segments':self.batch}
        with patch.object(voice,'model_reply',side_effect=model):
            packets=voice.spoken_reply({**self.cfg,'speechProvider':'realtime'},
                {'text':'my question','history':[{'role':'user','content':'earlier'}],'confirm':True},
                lambda: True)
            self.assertEqual(next(packets)['answer']['segments'],self.batch)
            self.assertEqual(list(packets)[-1],{'done':True})
        sock.close.assert_called_once()
        self.assertNotIn('earlier',str(sock.send.call_args_list))
        self.assertNotIn('my question',str(sock.send.call_args_list))

    def test_voice_setup_failure_keeps_the_text_result_and_never_retries(self):
        answer = {'mode':'model','segments':self.batch_for_test()}
        with patch.object(voice, 'prepare_voice', side_effect=voice.ServiceError('offline','network')) as prep, \
                patch.object(voice, 'model_reply', return_value=answer) as chat:
            packets = voice.spoken_reply({**self.cfg,'speechProvider':'realtime'},
                {'text':'你好','confirm':True}, lambda: True)
            self.assertEqual(next(packets),{'answer':answer})
            with self.assertRaises(voice.ServiceError):
                next(packets)
            self.assertEqual((prep.call_count,chat.call_count),(1,1))

    @staticmethod
    def batch_for_test():
        return [{'text':'你好', 'gesture':'wave', 'emotion':'happy'}]

    def test_dialogue_requires_both_opt_ins_and_official_profile(self):
        cfg = {**self.cfg,'speechProvider':'realtime'}
        data = {'text':'你好','confirm':True}
        with patch.object(voice,'model_reply') as chat, patch.object(voice,'prepare_voice') as prep:
            for config,body in [(self.cfg,data),(cfg,{'text':'hi'}),(cfg,dict(data,text='')),
                                (dict(cfg,baseUrl='https://example.invalid/v1'),data)]:
                with self.assertRaises(ValueError):
                    next(voice.spoken_reply(config,body,lambda: True))
            chat.assert_not_called()
            prep.assert_not_called()

    def test_empty_second_line_is_a_failure_and_does_not_repeat_the_first(self):
        _, sock = self.stream_fixture()
        done = {'type':'response.done', 'response':{'status':'completed'}}
        sock.recv.side_effect = map(json.dumps, [{'type':'session.updated'},
            {'type':'response.output_audio.delta', 'delta':self.packet}, done, done])
        with self.assertRaises(voice.ServiceError):
            list(voice.pcm_chunks(self.cfg, self.batch, 'marin'))
        self.assertEqual(sock.send.call_count, 3)
        sock.close.assert_called_once()

    def test_socket_peek_is_non_consuming_and_detects_stop(self):
        import socket
        a, b = socket.socketpair()
        with a, b:
            self.assertTrue(voice.still_listening(a))
            b.sendall(b'x')
            self.assertTrue(voice.still_listening(a))
            self.assertEqual(a.recv(1), b'x')
            b.shutdown(socket.SHUT_WR)
            a.settimeout(1)
            self.assertEqual(a.recv(1), b'')
            self.assertFalse(voice.still_listening(a))
    def test_no_consent_no_request(self):
        for path in ['speech','transcribe','live','dialogue']:
            h=MagicMock(path='/api/studio/'+path)
            h.headers=Message();h.headers['Content-Length']='2';h.headers['Content-Type']='application/json'
            h.rfile=io.BytesIO(b'{}')
            with patch.object(voice,'scoped_config') as auth:
                voice.handle_studio_voice(h)
                auth.assert_not_called()
            self.assertEqual(h.api_json.call_args.args[-1],400)


if __name__=='__main__':unittest.main()
