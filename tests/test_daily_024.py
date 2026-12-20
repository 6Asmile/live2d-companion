from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import pi_bridge as pi
import qq_timeline


class Daily24(unittest.TestCase):
    def test_local_player_does_not_forward_identity(self):
        row=dict(state='playing',positionMs=3000,ageMs=10,rate=1,durationMs=60000)
        self.assertEqual(qq_timeline.clean(dict(row,title='private',artist='private')),row)
        self.assertEqual(qq_timeline.clean(dict(row,rate=-1)),{'state':'unavailable'})

    def test_fit_order_and_pose(self):
        page=dict(scene='atelier',wardrobe={'lining':['jade','satin','jade','not-here']},
                  capabilities={'gestures':['wave','tap','knee','nod'],'expressions':['joy']})
        self.assertEqual(pi.room(page)['wardrobe']['lining'],['jade','satin'])
        choices=pi.targets(page,True)
        pose=dict(tool='play_gesture',target='wave',expression='joy',footwork='tap')
        self.assertEqual(pi.action(pose,choices)['footwork'],'tap')
        for wrong in (dict(target='knee'),dict(footwork='wave'),dict(target='nod')):
            with self.assertRaises(pi.ServiceError):
                pi.action({**pose,**wrong},choices)

    def test_conflict_rejected_before_effect(self):
        choices=pi.targets({},True)
        for second in [dict(tool='set_view',target='bust'),dict(tool='change_scene',target='atelier')]:
            with self.assertRaises(pi.InvalidStep) as exc:
                pi.sequence([dict(tool='set_view',target='full'),dict(second,together=True)],choices)
            self.assertEqual(exc.exception.index,2)

    def test_sdk_tools(self):
        if not pi.runtime():
            self.skipTest('Pi dependencies optional')
        start=subprocess.Popen
        fixture=Path(__file__).with_name('pi-scripted-provider.mjs').resolve().as_uri()
        config=dict(chatEngine='pi',provider='openai',baseUrl=pi.OPENAI,model='gpt-4.1-mini',apiKey='synthetic')
        room=dict(scene='classroom',objects=[],capabilities=dict(scenes=['observatory'],views=['full'],lights=['moon']))
        for case in ('parallel','card','web'):
            def offline(argv,**kw):
                kw['env']['PI_TEST_CASE']=case
                return start([argv[0],'--import',fixture,*argv[1:]],**kw)
            with self.subTest(case=case),patch.object(pi.subprocess,'Popen',offline):
                payload=dict(delegated=True,room=room,text='a fresh request',turnId='demo',cards=True,web=case=='web')
                events=pi.events(config,payload,'local',lambda:True)
                try:
                    if case=='parallel':
                        first=next(events)
                        self.assertEqual(first['tool'],'play_sequence')
                        self.assertTrue(first['steps'][1]['together'])
                        receipt=dict(ticket=first['ticket'],turnId='demo',ok=False,failedStep=1,completedSteps=1)
                        self.assertFalse(pi.receive(receipt,'other'))
                        self.assertTrue(pi.receive(receipt,'local'))
                        self.assertFalse(pi.receive(receipt,'local'))
                    elif case=='web':
                        self.assertEqual(next(events)['notice'],'searching')
                        self.assertEqual(next(events)['card']['sources'][0]['title'],'test')
                    else:
                        self.assertEqual(next(events)['card']['kind'],'code')
                    self.assertTrue(next(events)['completed'])
                finally:
                    events.close()
