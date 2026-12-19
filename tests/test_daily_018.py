import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch, MagicMock

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import companion_api as api
import studio_voice as voice
import companion_voice as prefs

class Daily018(unittest.TestCase):
    def test_wait_for_speaker_by_default_but_keep_explicit_choices(self):
        sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
        for config, expected in [({},'low'),({'liveTiming':'medium'},'medium'),({'liveTiming':'high'},'high')]:
            with self.subTest(expected=expected), patch.object(voice,'upstream',return_value={'transport':{'type':'webrtc','sdp':sdp}}) as post:
                voice.create_call(config,sdp)
                self.assertEqual(json.loads(post.call_args.args[2])['session']['speech_eagerness'],expected)
                self.assertEqual(prefs.speech_preferences({},config)['liveTiming'],expected)
                self.assertEqual('换气' in json.loads(post.call_args.args[2])['session']['instructions'],expected=='low')

    def test_live_and_speech_have_independent_tagged_catalogs(self):
        voices = prefs.voice_options()
        self.assertEqual(len(voices['live']),40)
        self.assertEqual(len(voices['realtime']),10)
        for key, label in voices['live'].items():
            self.assertRegex(label,r' · (男|女)声')
            self.assertEqual(prefs.speech_preferences({'liveVoice':key})['liveVoice'],key)
        self.assertEqual(prefs.validate_voice({'voiceId':'willow','speechProvider':'realtime',
            'apiKey':'test','allowPaidSpeech':True},{},'openai',voice.OPENAI)['voiceId'],'')

    def test_new_session_selectors(self):
        sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
        for name in ['gpt-live-1.1','gpt-live-1.2']:
            with patch.object(voice,'upstream',return_value={'transport':{'type':'webrtc','sdp':sdp}}) as request:
                voice.create_call({'liveModel':name,'liveTiming':'low','liveVoice':'bailin','voiceId':'sage'},sdp)
                session=json.loads(request.call_args.args[2])['session']
                self.assertEqual((session['model'],session['audio']['output']['voice'],session['speech_eagerness']),(name,'bailin','low'))
                self.assertNotIn('delegation',session)
                self.assertNotIn('AI 伙伴',session['instructions'])
        for k in ['liveModel','liveVoice','chatEngine','liveTiming','liveStyle']:
            with self.assertRaises(ValueError):prefs.speech_preferences({k:'unknown'})

    def test_stale_tab_rejected_even_when_only_credential_changed(self):
        first={'provider':'openai','baseUrl':'https://example.invalid','apiKey':'old'}
        h=MagicMock(headers={'Origin':'http://localhost','X-Daily-Scope':api.service_scope(first)})
        with patch.object(api,'load_config',return_value=dict(first,apiKey='new')):
            with self.assertRaises(ValueError):api.scoped_config(h)
        with patch.object(api,'load_config',return_value=dict(first,voiceId='sage')):
            self.assertEqual(api.scoped_config(h)['voiceId'],'sage')

    def test_integrity_and_render_budget(self):
        for text in ['甲'*358,'一二三。'*7,'🌙'*2001,'说完这句。\n接着上一段。']:
            result=api.normalize_reply(text)
            self.assertEqual(result['text'],text)
            self.assertEqual(''.join(x['text'] for x in result['segments']),text[:1800])
        line='已经到了。'
        result=api.normalize_reply(line+json.dumps({'segments':[{'text':line}]}))
        self.assertEqual(result['text'],line)
        with self.assertRaises(ValueError):api.normalize_reply(line+'{"segments":[')

    def test_no_asr_truncation(self):
        with patch.object(voice,'upstream',return_value={'text':'春'*2080}):
            self.assertEqual(len(voice.transcribe({},b'OggS'+bytes(40),'audio/ogg')['text']),2080)

    def test_manual_request_is_limited_to_matching_motion(self):
        def check(text):
            return api.mark_request({'segments':[{'gesture':'wave'}]},text).get('requested')
        self.assertTrue(check('请再挥一次手'))
        self.assertFalse(check('别挥手'))
        self.assertFalse(check('请点头'))

    def test_pi_receipts_and_text_precede_speech(self):
        cfg={'provider':'openai', 'voiceId':'sage'}
        answer={'segments':[{'text':'已经到了。','emotion':'happy'}]}
        def result():
            yield {'tool':'change_scene','target':'observatory'}
            yield {'answer':answer}
        with patch.object(voice,'prepare_voice',return_value=object()), \
                patch.object(voice,'speak_lines',return_value=iter([{'done':True}])) as speak, \
                patch.object(voice,'close_voice'):
            frames=list(voice.with_voice(cfg,result(),lambda:True))
            self.assertEqual([list(m)[0] for m in frames],['tool','answer','done'])
            speak.assert_called_once()

    def test_receipts_bind_to_request_and_cannot_repeat(self):
        import pi_bridge,queue
        q=queue.Queue()
        with patch.dict(pi_bridge.PENDING,{'one':('a',q)},clear=True):
            data={'ticket':'one','ok':True,'scene':'observatory','objects':['moon','no_such_object']}
            self.assertFalse(pi_bridge.receive(data,'b'))
            self.assertTrue(pi_bridge.receive(data,'a'))
            self.assertFalse(pi_bridge.receive(data,'a'))
            self.assertEqual(q.get_nowait()['objects'],['moon'])
