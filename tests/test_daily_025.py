"""Voice delivery contracts. Does not use microphones or paid services."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import studio_voice as voice


class DeliveryTest(unittest.TestCase):
    def test_same_sentence_different_strength(self):
        text='哦，原来你还记得。'
        for emotion in voice.DELIVERY:
            with self.subTest(emotion=emotion):
                a,b=[voice.speech_lines([dict(text=text,emotion=emotion,intensity=i)])[0] for i in (.2,.85)]
                self.assertEqual((a[0],b[0]),(text,text))
                self.assertNotEqual(a[1],b[1])

    def test_do_not_echo_untrusted_fields(self):
        for v in (['bad'],float('nan'),-100,True,'bad'):
            line=voice.speech_lines([dict(text='好',emotion='happy',intensity=v)])[0]
            self.assertNotIn('bad',line[1])

    def test_preserve_transition(self):
        a,b=voice.speech_lines([dict(text='哦。',emotion='surprised',intensity=.75),
                                dict(text='我懂了。',emotion='caring',intensity=.4)])
        self.assertNotEqual(b[1],voice.speech_lines([dict(text=b[0],emotion='caring',intensity=.4)])[0][1])


class LocalRoleTest(unittest.TestCase):
    def test_missing_engines_do_not_route_to_network(self):
        import role_voice
        from unittest.mock import patch
        with patch.object(role_voice,'installed',return_value=False),patch.object(voice,'prepare_voice') as network:
            self.assertEqual(role_voice.local_voices(),[])
            with self.assertRaises(voice.ServiceError):
                list(voice.pcm_chunks(dict(speechProvider='role'),'你好','Serena'))
            network.assert_not_called()

    def test_role_selection_and_same_phrase(self):
        from unittest.mock import patch
        import companion_voice,role_voice
        with patch.object(role_voice,'installed',side_effect=lambda k:k=='qwen'),patch.object(role_voice.worker,'render',return_value=[]) as worker:
            cfg=companion_voice.validate_voice(dict(speechProvider='role',voiceId='Serena',expressionLevel='expressive'),{},'local','')
            with self.assertRaises(ValueError):
                companion_voice.validate_voice(dict(speechProvider='role',voiceId='file:///x'),{},'local','')
            list(voice.pcm_chunks(cfg,[dict(text='你好',intensity=.6,emotion='happy')],'Serena'))
            jobs, speaker, indexed, _=worker.call_args.args
            self.assertEqual((speaker,indexed),('Serena',True))
            self.assertAlmostEqual(jobs[0]['amount'],.81)
            self.assertIn('情绪饱满',jobs[0]['direction'])

    def test_worker_cancel_and_pcm_protocol(self):
        from unittest.mock import patch,Mock
        import role_voice,queue
        obj=role_voice.Worker()
        obj.messages=queue.SimpleQueue()
        obj.messages.put({'pcm':'AAA='})
        obj.messages.put({'end':True})
        with patch.object(role_voice,'select',return_value='qwen'),patch.object(obj,'start'):
            obj.proc=Mock()
            obj.proc.poll.return_value=None
            actual=list(obj.render([{}],'Serena',True,lambda:True))
            self.assertEqual(actual,[{'pcm':'AAA=','segment':0},{'endSegment':0},{'done':True}])
            proc=obj.proc
            self.assertEqual(list(obj.render([{}],'Serena',True,lambda:False)),[])
            proc.kill.assert_called_once()
            self.assertIsNone(obj.proc)

    def test_authorized_track_only(self):
        import pi_bridge
        for state,actions in [('empty',None),('playing',['pause','stop']),('paused',['play','stop']),('invalid',None)]:
            req=dict(capabilities=dict(player=True,vocal=state))
            self.assertEqual(pi_bridge.targets(req,False).get('vocal_control'),actions)
            self.assertNotIn('vocal_control',pi_bridge.targets(req,True))
            self.assertNotIn('vocal_control',pi_bridge.targets(dict(req,calling=True),False))

    def test_round_score(self):
        from render_round import score
        data,=score()
        self.assertEqual(data['time'],[0,19200])
        self.assertEqual(data['phoneme'].split().count('zh_la1'),32)
        self.assertEqual(data['note_pitch'].split()[-4:],['65','60','65','0'])

    def test_sample_paths_and_device_receipt(self):
        import tempfile,json,role_voice
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as base,patch.object(role_voice,'ROOT',Path(base)):
            self.assertIsNone(role_voice.sample_name('../other','subtle'))
            self.assertIsNone(role_voice.sample_name('Serena','../expressive'))
            self.assertEqual(role_voice.auditions(),[])
            root=Path(base)/'weights/qwen'
            exe=role_voice.interpreter('qwen')
            exe.parent.mkdir(parents=True);exe.touch()
            for file in role_voice.FILES['qwen']:
                (root/file).parent.mkdir(parents=True,exist_ok=True)
                (root/file).touch()
            self.assertEqual(role_voice.local_voices(),[])
            (root/'verified.json').write_text(json.dumps(dict(engine='qwen',device='cpu')))
            self.assertIn('Serena',role_voice.local_voices())
            (Path(base)/'device.txt').write_text('cuda')
            self.assertEqual(role_voice.local_voices(),[])
