"""Offline regressions for authenticated traffic, speech and hand instructions."""
from io import BytesIO
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import urllib.error

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import companion_api as api
import companion_voice as speech
import model_health as health

SETTINGS = {'provider':'openai','baseUrl':health.OPENAI,'model':'gpt6-luna','apiKey':'fixture'}


def reply(data):
    return BytesIO(json.dumps(data).encode())


class Health(unittest.TestCase):
    def test_check_recommends_visible_id_and_never_calls_chat(self):
        calls = []
        def provider(req, timeout):
            calls.append((req.get_method(), req.full_url))
            self.assertEqual(req.get_header('Authorization'), 'Bearer fixture')
            if req.full_url.endswith('/models'):
                return reply({'data':[{'id':'gpt-6-luna'}]})
            if req.full_url.endswith('gpt-6-luna'):
                return reply({'id':'gpt-6-luna'})
            raise urllib.error.HTTPError(req.full_url,404,'',{},reply({'error':{'code':'model_not_found'}}))
        with patch.object(health,'open_service',provider):
            r=health.check_visible(SETTINGS)
            self.assertEqual(r['suggestion'],'gpt-6-luna')
            self.assertNotIn('fixture',json.dumps(r))
            self.assertEqual(health.check_visible(SETTINGS|{'model':r['suggestion']})['state'],'visible')
            self.assertTrue(all(m=='GET' and '/models' in u for m,u in calls))
            self.assertEqual(health.check_visible(SETTINGS|{'baseUrl':'https://example.org/v1'})['state'],'unknown')
            self.assertEqual(len(calls),3)

    def test_redaction_and_classification(self):
        for status,code,kind in [(401,None,'auth'),(403,None,'forbidden'),(404,'model_not_found','model_not_found'),
                            (404,None,'endpoint'),(429,'rate_limit_exceeded','rate'),(429,'credit_balance_exhausted','quota'),
                            (429,'api_key_spend_limit_exceeded','quota'),(503,None,'service'),(302,None,'redirect')]:
            e=urllib.error.HTTPError('https://example.org',status,'fixture',{'x-request-id':'invalid fixture'},
                                     reply({'error':{'code':code,'message':'fixture'}}))
            r=health.http_failure(e).response()
            self.assertEqual(r['kind'],kind)
            self.assertNotIn('fixture',json.dumps(r))
        with self.assertRaises(health.ServiceError):
            health.check_visible(SETTINGS|{'apiKey':''})
        with self.assertRaises(health.ServiceError):
            health.check_visible(SETTINGS|{'model':'../models'})
        with patch.object(health,'open_service',side_effect=TimeoutError):
            with self.assertRaises(health.ServiceError):
                health.check_visible(SETTINGS)

    def test_no_redirect_or_implicit_voice(self):
        self.assertIsNone(health._NoRedirect().redirect_request(None))
        with self.assertRaises(ValueError):
            api.validate_config(SETTINGS|{'speechProvider':'realtime'}, {})
        chosen=api.validate_config(SETTINGS|{'speechProvider':'realtime','allowPaidSpeech':True}, {})
        moved=api.validate_config({'provider':'openai','baseUrl':'https://example.org/v1','model':'local'},chosen)
        self.assertEqual(moved['speechProvider'],'system')
        self.assertFalse(moved['apiKey'])
        with self.assertRaises(ValueError):
            speech.realtime_speech('ok', moved)

    def test_realtime_pcm_is_separate_from_chat(self):
        import base64,types
        class Fake:
            events=iter([{'type':'session.updated'},{'type':'response.output_audio.delta',
                'delta':base64.b64encode(b'\x55\x25'*2400).decode()},{'type':'response.done','response':{'status':'completed'}}])
            sent=[]
            def send(self, raw):self.sent.append(json.loads(raw))
            def recv(self):return json.dumps(next(self.events))
            def close(self):self.closed=True
        sock=Fake()
        with patch.dict(sys.modules,{'websocket':types.SimpleNamespace(create_connection=lambda *a,**k:sock)}):
            data=speech.realtime_speech('你好', SETTINGS)
        self.assertTrue(sock.closed)
        self.assertEqual(data['duration'],.1)
        self.assertEqual(len(data['frames']),5)
        self.assertEqual(sock.sent[0]['session']['audio']['output']['format']['rate'],24000)
        self.assertEqual(sock.sent[1]['response']['conversation'],'none')

    def test_settings_are_allowlisted_and_header_values_are_safe(self):
        public=api.public_config(SETTINGS|{'debugToken':'fixture','privateComment':'fixture'})
        self.assertNotIn('fixture', json.dumps(public))
        self.assertTrue(public['hasKey'])
        for bad in ('fix\nture','fixture\r\nbad','fixt ure','假fixture',{},None):
            with self.subTest(key=repr(bad)), self.assertRaises(ValueError) as ctx:
                api.validate_config(SETTINGS|{'apiKey':bad},{})
            self.assertNotIn('fixture',str(ctx.exception))
        old=api.validate_config(SETTINGS,{})
        self.assertFalse(api.validate_config(SETTINGS|{'clearKey':True},old)['apiKey'])
        with self.assertRaises(ValueError):
            api.validate_config(SETTINGS|{'baseUrl':'https://example.org:abc/v1'},{})

    def test_model_list_unavailable_does_not_fabricate_a_match(self):
        def provider(req, timeout):
            code=403 if req.full_url.endswith('/models') else 404
            raise urllib.error.HTTPError(req.full_url, code, 'fixture', {},
                                         reply({'error':{'code':'model_not_found'}}))
        with patch.object(health,'open_service',provider):
            result=health.check_visible(SETTINGS)
        self.assertEqual(result['state'],'unavailable')
        self.assertIsNone(result['suggestion'])
        self.assertNotIn('fixture',json.dumps(result))

    def test_generation_timeouts_and_malformed_responses_are_localized(self):
        with patch.object(api,'open_service',side_effect=TimeoutError):
            with self.assertRaises(health.ServiceError) as context:
                api.model_reply(SETTINGS,[],'测试')
        self.assertEqual(context.exception.kind,'timeout')
        with patch.object(api,'open_service',return_value=BytesIO(b'\xff\xfdfixture')):
            with self.assertRaises(ValueError) as e:
                api.model_reply(SETTINGS,[],'测试')
        self.assertNotIn('fixture',str(e.exception))

    def test_transport_errors_are_actionable_and_redacted(self):
        import http.client
        import socket
        import ssl
        cases=[
            (TimeoutError('fixture'), 'timeout'),
            (socket.gaierror(11001,'fixture'), 'dns'),
            (ssl.SSLCertVerificationError('fixture'), 'certificate'),
            (ssl.SSLError('fixture'), 'tls'),
            (OSError('Tunnel connection failed: 502 fixture'), 'proxy'),
            (ConnectionRefusedError('fixture'), 'refused'),
            (ConnectionResetError('fixture'), 'disconnected'),
            (http.client.IncompleteRead(b'fixture'), 'disconnected'),
            (http.client.RemoteDisconnected('fixture'), 'disconnected'),
            (OSError(10051,'fixture'), 'unreachable'),
            (OSError('fixture'), 'network')]
        for reason,kind in cases:
            for cause in (reason,urllib.error.URLError(reason)):
                with self.subTest(kind=kind),patch.object(api,'open_service',side_effect=cause) as call:
                    with self.assertRaises(health.ServiceError) as caught:
                        api.model_reply(SETTINGS,[],'fixture')
                    self.assertEqual(caught.exception.kind,kind)
                    self.assertNotIn('fixture',json.dumps(caught.exception.response()))
                    self.assertEqual(call.call_count,1)
                with patch.object(health,'open_service',side_effect=cause):
                    with self.assertRaises(health.ServiceError) as caught:
                        health.check_visible(SETTINGS)
                    self.assertEqual(caught.exception.kind,kind)
                    self.assertNotIn('fixture',json.dumps(caught.exception.response()))
        self.assertEqual(health.classify(407,'').kind,'proxy')
        self.assertEqual(health.classify(504,'').kind,'timeout')

    def test_luna_short_chat_and_compatible_services(self):
        for url in [health.OPENAI, 'https://example.org/v1']:
            data={'choices':[{'message':{'content':'你好'}}]}
            with patch.object(api,'open_service',return_value=reply(data)) as call:
                api.model_reply(SETTINGS|{'model':'gpt-6-luna','baseUrl':url},[],'你好')
                payload=json.loads(call.call_args.args[0].data)
                self.assertEqual(payload.get('reasoning_effort'),'none' if url==health.OPENAI else None)
        with patch.object(api,'open_service') as call:
            with self.assertRaises(health.ServiceError) as err:
                api.model_reply(SETTINGS|{'apiKey':''},[],'fixture')
            self.assertEqual(err.exception.kind,'missing_key')
            call.assert_not_called()

    def test_gestures(self):
        for g in ('wave','present','hand_to_heart','open_arms','tilt','nod'):
            self.assertEqual(api.normalize_reply({'segments':[{'text':'你好','gesture':g}]})['segments'][0]['gesture'],g)
        self.assertEqual(api.normalize_reply({'segments':[{'text':'你好','gesture':{},'emotion':[]}]})['segments'][0]['gesture'],'none')


if __name__=='__main__':
    unittest.main()
