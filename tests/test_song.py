"""Mandarin song contracts, no models or remote traffic required."""
from copy import deepcopy
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import render_song
import pi_bridge
from song_score import compile_score, performance, articulation


class TestSong(TestCase):
    def setUp(self):
        self.data = render_song.read(render_song.TEMPLATE)
        sounds = [s for row in self.data['lines'] for s in row['pinyin'].split()]
        self.phones = {'zh_'+s for s in sounds}
        self.dictionary = {s[:-1] for s in sounds}

    def compile(self):
        return compile_score(self.data, self.phones, self.dictionary)

    def test_score_uses_absolute_beats_and_authored_readings(self):
        score, words = self.compile()
        self.assertEqual(score[0]['time'], [0,19200])
        self.assertEqual(len(words),28)
        self.assertEqual((words[7].start,words[-1].sound), (4800,'hang'))
        self.assertEqual(score[0]['note_pitch'].split().count('0'),4)
        self.data['bpm'] = 97
        score, words = self.compile()
        self.assertEqual(score[0]['time'][1],round(64*30000/97))
        self.assertEqual(words[-1].end,round(62*30000/97))

    def test_edited_lines_are_checked_before_phonetics(self):
        line = self.data['lines'][0]
        del line['pinyin']
        self.assertIsNone(compile_score(self.data,self.phones,self.dictionary,validate_only=True))
        with self.assertRaises(ValueError):
            self.compile()
        line['text'] = 'too long'
        with self.assertRaises(ValueError):
            compile_score(self.data,self.phones,self.dictionary,validate_only=True)

    def test_reject_unavailable_pronunciation(self):
        self.dictionary.remove('wan')
        with self.assertRaisesRegex(ValueError, '晚'):
            self.compile()

    def test_no_partial_render_for_invalid_notes(self):
        for key,value in [('rest',-1),('text','字'),('midi',[True]*7),('midi',[127]*7),
                          ('pinyin','../../bad'),('eighths',[1.5]*7),('eighths',[0]*7)]:
            with self.subTest(field=key),self.assertRaises(ValueError):
                row = deepcopy(self.data['lines'][0])
                row[key] = value
                compile_score(dict(self.data,lines=[row]),self.phones,self.dictionary)
        self.data['bpm'] = 50
        with self.assertRaisesRegex(ValueError,'时长'):
            self.compile()

    def test_real_phoneme_intervals_are_used(self):
        _,words = self.compile()
        words = words[:1]
        track = performance(self.data,words,600,[(20,535,'wan')],[(20,95,'w'),(95,535,'an')])
        self.assertEqual(track['words'][0]['start'],20)
        self.assertEqual(track['marks'][1]['end'],535)
        self.assertEqual(articulation('b')[0],0)
        self.assertLess(articulation('u')[1],articulation('i')[1])
        with self.assertRaises(ValueError):
            performance(self.data,words,600,[(20,535,'wa')],[(20,535,'a')])
        with self.assertRaises(ValueError):
            performance(self.data,words,600,[(20,535,'wan')],[(20,95,'w'),(84,535,'an')])

    def test_missing_environment_and_cancel_before_model(self):
        with patch.object(render_song,'ready',return_value=False),patch.object(render_song,'run') as run:
            with self.assertRaisesRegex(ValueError,'演唱环境'):
                list(render_song.render(Path('.'),self.data))
            run.assert_not_called()
        with patch.object(render_song,'ready',return_value=True),patch.object(render_song,'run') as run,\
                patch.object(render_song,'compile_local',return_value=self.compile()):
            self.assertEqual(list(render_song.render(Path('.'),self.data,lambda:False)),[])
            run.assert_not_called()

    def test_only_explicit_local_choices_are_offered_to_pi(self):
        caps = dict(player=True, vocal='empty')
        def allowed(calling=False, delegated=False):
            return pi_bridge.targets(dict(capabilities=caps, calling=calling), delegated).get('vocal_control', [])
        self.assertEqual(allowed(), [])
        caps['songPicks'] = ['other', 'song_zh', 'play', 'song_round']
        self.assertEqual(allowed(), ['song_zh','song_round'])
        self.assertEqual(allowed(calling=True), [])
        self.assertEqual(allowed(delegated=True), [])
        caps['vocal'] = 'paused'
        self.assertEqual(allowed(), ['play','stop'])
        caps['vocal'] = 'playing'
        self.assertEqual(allowed(), ['pause','stop'])
        caps['player'] = False
        self.assertEqual(allowed(), [])

    def test_role_tts_and_singer_are_mutually_exclusive(self):
        with render_song.worker.lock, self.assertRaisesRegex(ValueError,'稍后'):
            with render_song.exclusive():
                self.fail('two voice models at once')
