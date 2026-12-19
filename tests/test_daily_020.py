"""0.20 bridge and transport regression tests with no model or microphone."""
from email.message import Message
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import companion_api as api
import pi_bridge as pi
import studio_voice as voice

CONFIG = {'chatEngine':'pi', 'provider':'openai', 'baseUrl':voice.OPENAI,
          'apiKey':'test-key-never-posted', 'model':'test'}
ROOM = {'view':'bust', 'scene':'classroom', 'objects':[], 'voiceStyle':'natural',
        'calling':True, 'capabilities':{'views':['full','bust','private'],
        'expressions':['shy','joy'], 'gestures':['wave','tilt','unknown']}}


def handler(path, data):
    h = MagicMock(path=path)
    body = json.dumps(data).encode()
    h.headers = Message()
    h.headers['Content-Length'] = str(len(body))
    h.headers['Content-Type'] = 'application/json'
    h.rfile, h.wfile = io.BytesIO(body), io.BytesIO()
    return h


def mock_process(*events):
    process = MagicMock()
    process.stdin = io.BytesIO()
    process.stdout = io.BytesIO(b''.join(json.dumps(item).encode()+b'\n' for item in events))
    process.poll.return_value = 0
    return process


class Daily020(unittest.TestCase):
    def test_live_uses_specific_instructions_and_direct_mode_stays_manual(self):
        sdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
        for engine in ('pi','direct'):
            with patch.object(voice,'upstream',return_value={'transport':{'type':'webrtc','sdp':sdp}}) as request:
                voice.create_call({'chatEngine':engine},sdp)
                instructions=json.loads(request.call_args.args[2])['session']['instructions']
                self.assertIn('倾诉',instructions)
                self.assertIn('告别',instructions)
                self.assertEqual('委托挂断' in instructions,engine=='pi')

    def test_stage_catalog_limits_program_and_ending(self):
        state = pi.room(dict(ROOM,gestureSide='left',viewLocked=True,gestureProgress=43))
        self.assertEqual((state['gestureSide'],state['viewLocked'],state['gestureProgress']),('left',True,43))
        options = pi.targets(ROOM,True)
        self.assertNotIn('focus_object',options)
        self.assertEqual(options['set_view'],['full','bust'])
        self.assertEqual(options['play_gesture'],['tilt','wave'])
        self.assertIn('all',options['set_expression'])
        self.assertIn('end_call',options)
        self.assertNotIn('end_call',pi.targets(ROOM,False))
        self.assertNotIn('end_call',pi.targets(dict(ROOM,calling=False),True))
        self.assertNotIn('play_gesture',pi.targets(dict(ROOM,quiet=True),True))
        self.assertNotIn('play_sequence',pi.targets(dict(ROOM,quiet=True),True))
        valid = dict(tool='play_gesture',target='wave',expression='shy',side='left',hold=True,durationMs=1800)
        request = dict(tool='play_sequence',target='',steps=[dict(tool='set_view',target='full'),valid])
        self.assertEqual(pi.action(request,options),request)
        for event in [dict(valid,target='walk'),dict(valid,side='R'),dict(valid,hold='true'),
                      dict(valid,durationMs=-1),dict(valid,durationMs=20001),dict(valid,durationMs=False),
                      dict(valid,expression='wink'),dict(valid,expression='all'),
                      dict(request,steps=[]),dict(request,steps=[valid]*9)]:
            with self.assertRaises(voice.ServiceError):
                pi.action(event,options)
        for tool,target in [('set_view','private'), ('set_voice_style','quiet'),('end_call','current'),
                            ('play_sequence',''), ('set_expression','all'),('focus_object','window')]:
            with self.assertRaises(voice.ServiceError):
                pi.action(dict(request,steps=[dict(tool=tool,target=target)]),options)

    def test_hint_degrades_without_calling_tools(self):
        mood = pi.hint('\x60\x60\x60json\n{"emotion":"happy","gesture":"nod","intensity":0.6}\n\x60\x60\x60')
        self.assertEqual(mood['hint'],dict(emotion='happy',gesture='nod',intensity=.6))
        self.assertFalse(mood['degraded'])
        for raw in ('','not json','{}','[]','{"emotion":"sad"}','{"tool":"end_call","target":"current"}',
                    '{"gesture":"unknown","intensity":"bad"}','{"emotion":[],"gesture":{},"intensity":1e309}'):
            result = pi.hint(raw)
            self.assertTrue(result['degraded'])
            self.assertEqual(result['hint']['gesture'],'none')
            self.assertNotIn('tool',result)
        self.assertEqual(pi.hint('{"emotion":"happy"}')['hint']['emotion'],'happy')
        self.assertEqual(pi.hint('{"emotion":"happy","gesture":"wave"}',[])['hint']['gesture'],'none')

    def test_tool_turn_scope_receipt_and_partial_completion(self):
        p = mock_process({'status':200},{'tool':'play_sequence','steps':[
            {'tool':'set_view','target':'full'},{'tool':'play_gesture','target':'wave','side':'right'}]},
            {'completed':True})
        data = dict(text='test',delegated=True,turnId='A-01',room=ROOM)
        with patch.object(pi,'runtime',return_value='fake'), patch.object(pi.subprocess,'Popen',return_value=p):
            events = pi.events(CONFIG,data,'scope',lambda: True)
            event = next(events)
            self.assertEqual(event['turnId'],'A-01')
            self.assertEqual(event['steps'][1]['side'],'right')
            receipt=dict(ticket=event['ticket'], turnId='A-01',ok=False,reason='interrupted',completedSteps=1,
                         view='full',scene='classroom',held=False,raw='NOT_FOR_MODEL')
            self.assertFalse(pi.receive(dict(receipt,turnId='A-02'),'scope'))
            self.assertFalse(pi.receive(receipt,'other'))
            self.assertTrue(pi.receive(receipt,'scope'))
            self.assertFalse(pi.receive(receipt,'scope'))
            self.assertEqual(next(events),{'completed':True,'turnId':'A-01'})
            sent=json.loads(p.stdin.getvalue().splitlines()[-1])
            self.assertEqual((sent['ok'],sent['view'],sent['completedSteps'],sent['reason']),
                             (False,'full',1,'interrupted'))
            self.assertNotIn('raw',sent)
            events.close()
            self.assertNotIn(event['ticket'],pi.PENDING)

    def test_endpoint_separates_invalid_hint_upstream_and_invalid_tool(self):
        inputs=dict(text='synthetic', confirm=True, delegated=True,room=ROOM,turnId='T-4')
        for events,status,kind in [
            ([{'status':429},{'failure':'turn'}],429,'upstream_rate'),
            ([{'status':401},{'failure':'turn'}],502,'upstream_auth'),
            ([{'status':504},{'failure':'turn'}],504,'timeout'),
            ([{'status':503},{'failure':'turn'}],502,'upstream'),
            ([{'failure':'model'}],422,'model'),
            ([{'failure':'network'}],502,'network'),
            ([],503,'agent_runtime'),
            ([{'tool':'set_view','target':'hands'}],422,'invalid_tool'),
            ([{'reply':'not JSON'}],200,None),
        ]:
            with self.subTest(kind=kind), patch.object(pi,'runtime',return_value='fake'), \
                    patch.object(voice,'scoped_config',return_value=CONFIG), \
                    patch.object(voice,'still_listening',return_value=True), \
                    patch.object(pi.subprocess,'Popen',return_value=mock_process(*events)):
                h = handler('/api/studio/agent',inputs)
                voice.handle_studio_voice(h)
                if kind:
                    response,code = h.api_json.call_args.args
                    self.assertEqual((code,response['kind']),(status,kind))
                    if kind.startswith('upstream'):
                        self.assertEqual(response['upstreamStatus'],events[0]['status'])
                else:
                    h.send_response.assert_called_once_with(200)
                    response = json.loads(h.wfile.getvalue())
                    self.assertTrue(response['degraded'])
                self.assertEqual(response['turnId'],'T-4')
                self.assertNotIn(CONFIG['apiKey'],str(response))

    def test_invalid_input_and_stale_session_are_not_model_failures(self):
        h=handler('/api/studio/agent',dict(text='test',confirm=True,turnId='request-id'))
        with patch.object(voice,'scoped_config',side_effect=ValueError('secret-not-disclosed')):
            voice.handle_studio_voice(h)
        reply,status=h.api_json.call_args.args
        self.assertEqual((status,reply['kind'],reply['turnId']),(422,'configuration','request-id'))
        self.assertNotIn('secret-not-disclosed',reply['error'])
        h=handler('/api/scene-receipt',dict(ticket='expired'))
        with patch.object(api,'scoped_config',return_value=CONFIG):
            api.CompanionAPI.do_POST(h)
        reply,status=h.api_json.call_args.args
        self.assertEqual((status,reply['kind'],reply['ok']),(409,'stale',False))
        h=handler('/api/studio/agent',dict(text='test'))
        h.headers.replace_header('Content-Length','not-a-number')
        voice.handle_studio_voice(h)
        reply,status=h.api_json.call_args.args
        self.assertEqual((status,reply['kind']),(400,'invalid_request'))

    def test_stream_failure_keeps_turn_and_error_type(self):
        def broken():
            yield {'tool':'read_scene'}
            raise voice.ServiceError('没有收到执行结果。','receipt_timeout')
        h=handler('/api/studio/agent',{})
        voice.stream_reply(h,broken(),{'turnId':'T-5'})
        h.send_response.assert_called_once_with(200)
        error=json.loads(h.wfile.getvalue().splitlines()[1])
        self.assertEqual((error['turnId'],error['kind'],error['status']),('T-5','receipt_timeout',504))

    def test_voice_style_post_preserves_latest_profile_and_linkage(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(api,'CONFIG_PATH',Path(tmp)/'config.json'), \
                patch.object(api,'LINKED_PROFILE',Path(tmp)/'source.json'):
            api.LINKED_PROFILE.write_text(json.dumps(CONFIG),encoding='utf-8')
            profile=dict(CONFIG,apiKey='',linkedKey=True,liveStyle='natural',liveVoice='marin',
                         voiceId='sage',buffering='smooth',futureOption=12)
            api.CONFIG_PATH.write_text(json.dumps(profile),encoding='utf-8')
            scope=api.service_scope(api.load_config())
            for data,key in [({'liveStyle':'quiet','model':'other'},scope),
                             ({'liveStyle':'other'},scope),({'liveStyle':'lively'},'bad'),
                             ({'liveStyle':'quiet'},None)]:
                with self.assertRaises(ValueError):
                    api.save_voice_style(data,key)
                self.assertEqual(json.loads(api.CONFIG_PATH.read_text('utf-8')),profile)
            h=handler('/api/voice-style',{'liveStyle':'lively'})
            h.headers['X-Daily-Scope']=scope
            api.CompanionAPI.do_POST(h)
            h.api_json.assert_called_once_with({'ok':True,'liveStyle':'lively'})
            self.assertEqual(json.loads(api.CONFIG_PATH.read_text('utf-8')),dict(profile,liveStyle='lively'))
            self.assertEqual(json.loads(api.LINKED_PROFILE.read_text('utf-8')),CONFIG)
            self.assertEqual(api.load_config()['apiKey'],CONFIG['apiKey'])


if __name__=='__main__':
    unittest.main()
