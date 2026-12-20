"""Scene planning and Pi's real SDK with a local, scripted response stream."""
from pathlib import Path
import queue
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import pi_bridge as pi


def sequence(*steps):
    return {'tool':'play_sequence','steps':list(steps)}


def change(name):
    return {'tool':'change_scene','target':name}


def look(name):
    return {'tool':'focus_object','target':name}


def options(scene, **params):
    return pi.targets({'scene':scene,'objects':list(pi.SCENE_OBJECTS[scene]),**params},True)


class Daily021(unittest.TestCase):
    def test_route_matrix_and_current_room_are_independent(self):
        all_objects=set().union(*pi.SCENE_OBJECTS.values())
        self.assertTrue(pi.SCENE_OBJECTS['observatory'])
        self.assertFalse(pi.SCENE_OBJECTS['classroom'])
        for source in pi.SCENES:
            choices=options(source)
            for destination,available in pi.SCENE_OBJECTS.items():
                for prop in all_objects:
                    with self.subTest(source=source,destination=destination,prop=prop):
                        request=sequence(change(destination),look(prop))
                        if prop in available:
                            self.assertEqual(pi.action(request,choices)['steps'],request['steps'])
                        else:
                            with self.assertRaises(pi.InvalidStep) as exc:
                                pi.action(request,choices)
                            self.assertEqual(exc.exception.response()['failedStep'],2)
                            self.assertEqual(exc.exception.kind,'invalid_tool')
                        self.assertEqual(choices,options(source))

    def test_objects_cannot_escape_room_or_capabilities(self):
        choices=options('atelier',objects=['window','moon'])
        self.assertEqual(choices['focus_object'],['window'])
        self.assertEqual(pi.action(look('window'),choices),look('window'))
        with self.assertRaises(pi.ServiceError):
            pi.action(look('moon'),choices)
        with self.assertRaises(pi.ServiceError):
            pi.action(look('book'),choices)
        route=sequence(change('observatory'),look('moon'),change('rain_study'),look('book'))
        self.assertEqual(pi.action(route,choices)['steps'],route['steps'])
        with self.assertRaises(pi.InvalidStep) as exc:
            pi.action(route,options('atelier',capabilities={'scenes':['observatory']}))
        self.assertEqual(exc.exception.index,3)
        with self.assertRaises(pi.ServiceError):
            pi.action(route,options('atelier',quiet=True))
        with self.assertRaises(pi.InvalidStep):
            pi.action(sequence(look('moon'),change('observatory')),choices)
        with self.assertRaises(pi.InvalidStep):
            pi.action(sequence(change('classroom'),look('window')),choices)

    def test_total_duration_is_checked_before_dispatch(self):
        choices=options('atelier')
        pose=dict(tool='set_expression',target='joy',durationMs=11000,hold=True)
        self.assertEqual(len(pi.action(sequence(pose,pose),choices)['steps']),2)
        for step in (dict(pose,durationMs=11001),dict(pose,durationMs=False),
                     dict(pose,durationMs=-1), dict(change('atelier'),durationMs=5)):
            with self.assertRaises(pi.InvalidStep) as exc:
                pi.action(sequence(pose,step),choices)
            self.assertEqual(exc.exception.index,2)
        with self.assertRaises(pi.ServiceError):
            pi.action(dict(tool='set_voice_style',target='lively',remember='true'),choices)

    def test_invalid_status_target_scene_and_partial_success_do_not_consume_ticket(self):
        result=queue.Queue()
        choices=options('classroom')
        command=pi.action(sequence(change('observatory'),look('moon')),choices)
        pending=pi.pending_call('s',result,'t',command,choices)
        success=dict(ticket='ticket',turnId='t',ok=True,scene='observatory',
                     tool='play_sequence',target='',completedSteps=2,status='completed')
        with patch.dict(pi.PENDING,{'ticket':pending},clear=True):
            for bad in (dict(tool='read_scene'),dict(target='moon'),dict(scene='atelier'),
                        dict(completedSteps=True),dict(completedSteps=1),dict(completedSteps=3),
                        dict(status='rejected'),dict(ok=False,failedStep=11)):
                self.assertFalse(pi.receive({**success,**bad},'s'))
            self.assertTrue(result.empty())
            self.assertTrue(pi.receive(success,'s'))
            self.assertFalse(pi.receive(success,'s'))
            self.assertEqual(result.get_nowait()['totalSteps'],2)
        with patch.dict(pi.PENDING,{'ticket':pending},clear=True):
            preflight=dict(success,ok=False,completedSteps=0,failedStep=2,status='rejected',reason='view_locked')
            self.assertTrue(pi.receive(preflight,'s'))
            self.assertEqual(result.get_nowait()['failedStep'],2)

    def test_operate_only_present_objects_after_every_scene_change(self):
        choices=options('classroom')
        self.assertNotIn('use_object',choices)
        self.assertNotIn('use_object',options('atelier',quiet=True))
        self.assertEqual(options('atelier',objects=['window'])['use_object'],['open_window','close_window'])
        for scene,objects in pi.SCENE_OBJECTS.items():
            for obj,operations in pi.OPERATIONS.items():
                for target in operations:
                    use={'tool':'use_object','target':target}
                    plan=sequence(change('atelier'),change(scene),use)
                    if obj in objects:
                        self.assertEqual(pi.action(plan,choices)['steps'][-1],use)
                    else:
                        with self.assertRaises(pi.InvalidStep) as exc:
                            pi.action(plan,choices)
                        self.assertEqual(exc.exception.index,3)
        sample=pi.room(dict(scene='rain_study',objects=['window','book'],windowOpen=True,
                            telescopeOpen=True,bookPage=2))
        self.assertTrue(sample['windowOpen'])
        self.assertEqual(sample['bookPage'],2)
        self.assertNotIn('telescopeOpen',sample)

    def test_installed_pi_single_decision_and_multi_call_refusal(self):
        if not pi.runtime():
            self.skipTest('Pi SDK and Node 22.19+ are optional')
        start=subprocess.Popen
        fixture=Path(__file__).with_name('pi-scripted-provider.mjs').resolve().as_uri()
        config=dict(chatEngine='pi',provider='openai',baseUrl=pi.OPENAI,
                    model='gpt-4.1-mini',apiKey='synthetic-offline')
        room=dict(scene='classroom',objects=[],capabilities={'scenes':['observatory']})
        payload=dict(delegated=True,room=room,text='测试',turnId='demo')
        for case in ('route','scope','two-calls','bad-args'):
            def offline(argv,**kw):
                kw['env']['PI_TEST_CASE']=case
                return start([argv[0],'--import',fixture,*argv[1:]],**kw)
            with self.subTest(case=case), patch.object(pi.subprocess,'Popen',offline):
                events=pi.events(config,payload,'local',lambda:True)
                try:
                    if case in ('route','scope'):
                        row=next(events)
                        second=look('moon') if case=='route' else dict(tool='use_object',target='use_telescope')
                        self.assertEqual(row['steps'],[change('observatory'),second])
                        self.assertTrue(pi.receive(dict(ticket=row['ticket'],turnId='demo',ok=True,
                                                        completedSteps=2,scene='observatory'),'local'))
                        self.assertEqual(list(events),[dict(completed=True,turnId='demo')])
                    else:
                        with self.assertRaises(pi.ServiceError) as exc:
                            next(events)
                        self.assertEqual(exc.exception.kind,'invalid_tool')
                finally:
                    events.close()


if __name__=='__main__':
    unittest.main()
