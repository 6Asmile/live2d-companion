"""Registration checks for the existing layered source. No network or external API."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
HAS_TOOLS = all(importlib.util.find_spec(pkg) is not None for pkg in ('PIL', 'numpy'))
if HAS_TOOLS:
    import numpy as np
    from PIL import Image
    sys.path.insert(0, str(ROOT/'scripts'))
    from import_asuna import CANVAS, FOLDER, SOURCE_SIZE, build, load_parts, normalize, point, speech_rig
    from inspect_alignment import compose_registered


@unittest.skipUnless(HAS_TOOLS, 'Install requirements.txt for the asset pipeline')
class RegistrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.base = Path(temp.name)
        cls.source = ROOT/'source/asuna_refined'
        cls.viewer = cls.base/'viewer'
        cls.work = cls.base/'qc'
        cls.cfg = build(cls.source, cls.viewer, cls.work)
        cls.layers = {layer['id']: layer for layer in cls.cfg['layers']}

    def test_speech_config_uses_only_the_timed_clip(self):
        saved = (ROOT/'viewer/asuna.js').read_text(encoding='utf8')
        generated = json.loads(saved[saved.index('(')+1:saved.rindex(')')])
        self.assertEqual(generated['speechRig'], self.cfg['speechRig'])
        rig = self.cfg['speechRig']
        self.assertLess(rig['o'][2], rig['a'][2])
        self.assertLess(rig['e'][3], rig['a'][3])
        self.assertTrue(0 < rig['jaw'] < .05)
        self.assertGreater(len(rig['cues']), 30)
        other = self.base/'other'
        (other/'source').mkdir(parents=True)
        (other/'source/demo.wav').write_bytes(b'other audio')
        self.assertNotIn('cues', speech_rig(other))

    def alpha(self, key):
        layer = self.layers[key]
        x, y = (round(v*d) for v, d in zip(layer['bbox'], CANVAS))
        frame = Image.new('L', CANVAS)
        with Image.open(self.viewer/layer['src']) as crop:
            frame.paste(crop.getchannel('A'), (x, y))
        return np.asarray(frame)

    def test_rig_structure(self):
        self.assertEqual(self.cfg['rigVersion'], 2)
        self.assertTrue(self.cfg['rigidArmor'])
        self.assertFalse(self.cfg['detachableClothes'])
        self.assertEqual(self.cfg['defaults']['physChest'], 0)
        self.assertEqual(len(self.layers), len(self.cfg['layers']))
        self.assertEqual(self.cfg['garmentRig']['version'], 1)
        ids = list(self.layers)
        self.assertEqual(ids[:ids.index('head_base')],
                         ['back_left', 'back_center', 'back_right', 'neck', 'body_base',
                          'arm_left', 'arm_right', 'shoulder_left', 'shoulder_right'])
        self.assertEqual(self.layers['body_base']['material'], 'torso')
        for suffix, side in (('left', 'L'), ('right', 'R')):
            arm = self.layers['arm_'+suffix]
            shoulder = self.layers['shoulder_'+suffix]
            self.assertEqual(arm['parent'], 'body_base')
            self.assertEqual(shoulder['parent'], arm['id'])
            self.assertEqual((arm['material'], shoulder['material']), ('sleeve', 'shoulder'))
            for layer in (arm, shoulder):
                self.assertEqual(layer['side'], side)
                self.assertEqual(layer['deformType'], 'body_base')
        for suffix in ('a', 'o', 'e', 'closed'):
            self.assertIn('mouth_'+suffix, self.layers)
        self.assertNotIn('eye_open_L', self.layers)
        self.assertNotIn('eye_open_R', self.layers)
        self.assertNotIn('mouth_open', self.layers)
        for field in self.cfg['voice'].values():
            self.assertEqual((self.viewer/field).read_bytes(),
                             (self.source/'source'/Path(field).name).read_bytes())
        script = (self.viewer/'asuna.js').read_text(encoding='utf-8')
        self.assertEqual(json.loads(script.removeprefix('window.CHARACTERS.unshift(').removesuffix(');\n')),
                         self.cfg)

    def test_texture_bounds_and_padding(self):
        pixels = 0
        for key, layer in self.layers.items():
            if 'procedural' in layer:
                continue
            with self.subTest(layer=key), Image.open(self.viewer/layer['src']) as image:
                self.assertTrue(layer['cropped'])
                self.assertTrue(all(0 <= v <= 1 for v in layer['bbox']))
                x0, y0, x1, y1 = (round(v*d) for v, d in zip(layer['bbox'], CANVAS*2))
                self.assertEqual(image.size, (x1-x0, y1-y0))
                self.assertEqual(image.mode, 'RGBA')
                l, t, r, b = image.getchannel('A').getbbox()
                self.assertGreaterEqual(min(l, t, image.width-r, image.height-b), 4)
                pixels += image.width*image.height
        self.assertLess(pixels, 2*CANVAS[0]*CANVAS[1])

    def test_stencil_order_and_default_eye_coverage(self):
        ids = list(self.layers)
        for name, side in [('left', 'L'), ('right', 'R')]:
            prefix = 'eye_'+name+'_'
            start = ids.index(prefix+'sclera')
            stack = ids[start:start+4]
            self.assertEqual(stack, [prefix+p for p in ('sclera', 'iris', 'lash', 'closed')])
            self.assertTrue(all(self.layers[key]['side'] == side for key in stack))
            iris = self.alpha(prefix+'iris') >= 128
            sclera = self.alpha(prefix+'sclera') >= 128
            self.assertGreater(iris.sum(), 1000)
            self.assertFalse(np.any(iris & ~sclera))
            self.assertEqual(self.layers['brow_'+name]['side'], side)

    def test_landmarks_and_hidden_neck_overlap(self):
        lm = self.cfg['landmarks']
        self.assertEqual(lm['noseTip'], point(878, 703))
        self.assertLess(lm['eyeOuterL']['x'], lm['eyeInnerL']['x'])
        self.assertGreater(lm['eyeOuterR']['x'], lm['eyeInnerR']['x'])
        self.assertLess(lm['neckTop']['y'], lm['chinTip']['y'])
        self.assertLess(lm['chinTip']['y'], lm['collarRimY'])
        self.assertLess(lm['mouthL']['x'], lm['mouth']['x'])
        self.assertGreater(lm['mouthR']['x'], lm['mouth']['x'])
        lo = round(point(0, 740)['y']*CANVAS[1])
        hi = round(point(0, 907)['y']*CANVAS[1])
        x = round(lm['neckCenterX']*CANVAS[0])
        self.assertGreaterEqual(self.alpha('neck')[lo:hi, x-35:x+35].min(), 250)
        self.assertGreater(self.alpha('head_base')[lo, x], 248)
        self.assertGreater(self.alpha('body_base')[hi, x], 248)

    def test_garment_attachments_and_visible_markers(self):
        rig = self.cfg['garmentRig']
        body = self.alpha('body_base')

        def opaque(marker, *layers):
            x, y = round(marker['x']*CANVAS[0]), round(marker['y']*CANVAS[1])
            for layer in layers:
                self.assertGreater(layer[y, x], 200, marker)

        for key in ('collar', 'armor', 'buckle', 'hemTop'):
            opaque(rig[key], body)
        for suffix, side in (('left', 'L'), ('right', 'R')):
            anchors = rig[side]
            arm, plate = self.alpha('arm_'+suffix), self.alpha('shoulder_'+suffix)
            hair = self.alpha('front_side_'+side)
            opaque(anchors['hairRoot'], hair, self.alpha('front_hair'))
            opaque(anchors['armpit'], arm, body)
            opaque(anchors['ornament'], plate, body)
            opaque(anchors['ornamentTip'], plate, arm)
            for key in ('shoulder', 'elbow', 'sleeve', 'cuff'):
                opaque(anchors[key], arm)
            for key in ('ornamentTip', 'elbow', 'sleeve'):
                x, y = round(anchors[key]['x']*CANVAS[0]), round(anchors[key]['y']*CANVAS[1])
                self.assertLess(hair[y, x], 16, key)
            overlap = np.count_nonzero((arm >= 128) & (plate >= 128), axis=1)
            rows = np.flatnonzero(overlap)
            self.assertGreater(len(rows), 320)
            self.assertTrue(np.all(np.diff(rows) == 1), 'Interrupted shoulder attachment')

    def test_split_garment_matches_original_composite(self):
        # Resizing and compositing are no longer performed in the same order.
        # Compare visible colors on light and dark backgrounds as well as alpha.
        parts = load_parts(self.source)
        source = Image.new('RGBA', SOURCE_SIZE)
        for key in ('torso', 'arm_left', 'arm_right', 'shoulder_left', 'shoulder_right'):
            part, origin = parts[key]
            source.alpha_composite(part, dest=origin)
        old = normalize(source)
        new = Image.new('RGBA', CANVAS)
        for layer in self.layers.values():
            if layer['deformType'] == 'body_base':
                origin = tuple(round(v*d) for v, d in zip(layer['bbox'], CANVAS))
                with Image.open(self.viewer/layer['src']) as texture:
                    new.alpha_composite(texture, dest=origin)
        opaque = np.asarray(old.getchannel('A')) >= 250
        self.assertGreater(np.asarray(new.getchannel('A'))[opaque].min(), 225)
        for color in ('#181422', 'white'):
            bg = Image.new('RGBA', CANVAS, color)
            a = np.asarray(Image.alpha_composite(bg, old), dtype=np.int16)
            b = np.asarray(Image.alpha_composite(bg, new), dtype=np.int16)
            delta = np.abs(a-b).max(axis=2)
            self.assertLess(np.count_nonzero(delta > 12), 600)
            self.assertLess(delta.max(), 55)

    def test_cropped_and_full_reference_are_pixel_identical(self):
        full = self.base/'full'
        build(self.source, full, self.base/'full-qc', cropped=False)
        for blink, mouth in [(False, 'closed'), (True, 'a'), (False, 'o'), (False, 'e')]:
            with self.subTest(blink=blink, mouth=mouth):
                a = compose_registered(self.viewer/FOLDER, blink=blink, mouth=mouth)
                b = compose_registered(full/FOLDER, blink=blink, mouth=mouth)
                self.assertEqual(a.tobytes(), b.tobytes())

    def test_repeat_import_has_identical_inputs_and_outputs(self):
        qc = self.base/'repeat-qc'
        build(self.source, self.base/'repeat', qc)
        initial = json.loads((self.work/'import-report.json').read_text(encoding='utf-8'))
        repeat = json.loads((qc/'import-report.json').read_text(encoding='utf-8'))
        self.assertEqual(len(initial['sourceHashes']), 31)
        outputs = {layer['src'] for layer in self.layers.values() if 'src' in layer}
        outputs.update(self.cfg['voice'].values())
        outputs.update(('asuna.js', (FOLDER/'layout.json').as_posix()))
        self.assertEqual(set(initial['outputHashes']), outputs)
        self.assertEqual(initial, repeat)


if __name__ == '__main__':
    unittest.main()
