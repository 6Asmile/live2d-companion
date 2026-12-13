#!/usr/bin/env python3
"""Build the WebGL rig from the original aligned parts, without changing the sources."""
import argparse
import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from chroma_key import chroma_key_green
from inspect_alignment import compose_registered

ROOT = Path(__file__).resolve().parents[1]
CANVAS = (1024, 1536)
SOURCE_SIZE = (1752, 2336)
CONTENT_H = round(SOURCE_SIZE[1] * CANVAS[0] / SOURCE_SIZE[0])
PAD_Y = (CANVAS[1] - CONTENT_H) // 2
FOLDER = Path('assets/asuna/layers/v2')


def point(x, y):
    return dict(x=x / SOURCE_SIZE[0], y=(y * CONTENT_H / SOURCE_SIZE[1] + PAD_Y) / CANVAS[1])


def normalize(image):
    """All parts share one registration. Resize before cropping to avoid subpixel drift."""
    result = Image.new('RGBA', CANVAS)
    result.paste(image.resize((CANVAS[0], CONTENT_H), Image.Resampling.LANCZOS), (0, PAD_Y))
    return result


def landmarks():
    w, h = SOURCE_SIZE

    def eye(x, y):
        return dict(**point(x, y), rx=72/w, ry=53*CONTENT_H/h/CANVAS[1])

    return dict(
        headPivot=point(880, 895), faceCenter=point(880, 610),
        faceRx=255/w, faceRy=300*CONTENT_H/h/CANVAS[1], bodyPivot=point(876, 1880),
        eyeL=eye(772, 618), eyeR=eye(983, 617),
        eyeInnerL=point(818, 619), eyeOuterL=point(699, 619),
        eyeInnerR=point(935, 618), eyeOuterR=point(1056, 618),
        browL=point(762, 525), browR=point(998, 525),
        noseRoot=point(878, 612), noseTip=point(878, 703),
        mouth=point(884, 780), mouthL=point(838, 768), mouthR=point(926, 768),
        cheekL=dict(**point(748, 688), rx=.035, ry=.015),
        cheekR=dict(**point(1018, 688), rx=.035, ry=.015),
        earL=point(681, 664), earR=point(1079, 664),
        jawL=point(738, 769), jawR=point(1021, 769), chinTip=point(880, 869),
        neckTop=point(880, 734), neckCenterX=880/w, neckHalfW=81/w,
        collarSideY=point(0, 853)['y'], collarRimY=point(0, 895)['y'],
        hairRootY=point(0, 200)['y'], bangsRootY=point(0, 200)['y'],
        ahogeMinY=point(0, 150)['y'], ahogeMaxY=point(0, 300)['y'],
        chestCenter=point(876, 1200),
        chestL=dict(**point(790, 1200), rx=.07, ry=.04),
        chestR=dict(**point(965, 1200), rx=.07, ry=.04),
        sleeveL=dict(x0=300/w, x1=660/w, y0=point(0, 1200)['y'], y1=point(0, 2250)['y']),
        sleeveR=dict(x0=1090/w, x1=1450/w, y0=point(0, 1200)['y'], y1=point(0, 2250)['y']),
        skirt=dict(waistY=point(0, 1800)['y'], hemY=.95, legX=.5),
    )


def garment_rig():
    """All anchors are measured on the original 1752 × 2336 canvas.

    'L' and 'R' mean screen sides. The arm textures include bare shoulders,
    fitted white sleeves and hands. The red-gold ornaments are separate.
    """
    return dict(
        version=1, shoulderLine=point(880, 1020), collar=point(880, 915),
        armor=point(880, 1240), armorBottom=point(880, 1500),
        buckle=point(950, 1785), beltTop=point(880, 1720), beltBottom=point(880, 1870),
        hemTop=point(880, 1900), hemBottom=point(880, 2335),
        L=dict(shoulder=point(620, 1018), armpit=point(593, 1260),
               ornament=point(674, 1030), ornamentTip=point(544, 1510),
               elbow=point(460, 1660), sleeve=point(490, 1580), cuff=point(290, 2170),
               hairRoot=point(675, 553)),
        R=dict(shoulder=point(1150, 1018), armpit=point(1160, 1260),
               ornament=point(1092, 1030), ornamentTip=point(1215, 1510),
               elbow=point(1300, 1660), sleeve=point(1260, 1580), cuff=point(1470, 2170),
               hairRoot=point(1099, 553)),
    )


def despill_outline(image):
    # The original green key already clamped excess G to R. Residual yellow-green
    # antialias pixels remain near the outline. Preserve the alpha and interior.
    edge = np.asarray(image.getchannel('A').filter(ImageFilter.MinFilter(7))) < 240
    pixels = np.array(image)
    r, g, b, a = pixels.transpose(2, 0, 1)
    spill = edge & (a > 0) & (g.astype(int) + 4 >= r) & (g > b.astype(int) + 7)
    g[spill] = np.minimum(g[spill], .56 * r[spill] + .44 * b[spill])
    return Image.fromarray(pixels)


def extend_neck(image):
    # The source is V-cut exactly under the neutral chin. Continue the intact
    # side outlines and shadow from the 14 rows below that cut behind the jaw.
    # The original pixels from y=879 down still sit beneath the rigid collar.
    band = np.asarray(image.crop((775, 879, 989, 893)))
    rows = np.arange(879 - 734, 0, -1) % 26
    image.paste(Image.fromarray(band[np.minimum(rows, 26 - rows)]), (775, 734))


def load_parts(source):
    path = source / 'parts/rig_manifest.json'
    manifest = json.loads(path.read_text(encoding='utf-8'))
    if (manifest['canvasW'], manifest['canvasH']) != SOURCE_SIZE:
        raise ValueError('Landmarks require the original 1752 × 2336 reference')
    parts = {}
    for item in manifest['layers']:
        name = item['id']
        x, y, right, bottom = (round(v * dim) for v, dim in zip(item['bbox'], SOURCE_SIZE * 2))
        with Image.open(source / 'parts' / item['file']) as raw:
            if name in parts or raw.size != (right-x, bottom-y):
                raise ValueError('Duplicate or misregistered part: ' + name)
            part = raw.convert('RGBA')
        if item['group'] in ('back', 'neck', 'head', 'side_left', 'side_right', 'bangs'):
            part = despill_outline(part)
        parts[name] = (part, (x, y))
    return parts


def make_layers(source, target, cropped):
    parts = load_parts(source)
    layers = []
    target.mkdir(parents=True, exist_ok=True)

    def save(key, label, kind, grid, sources=None, **extra):
        image = Image.new('RGBA', SOURCE_SIZE)
        for name in sources or (key,):
            part, origin = parts.pop(name)
            image.alpha_composite(part, dest=origin)
        if key == 'neck':
            extend_neck(image)
        image = normalize(image)
        box = image.getchannel('A').getbbox()
        if box is None:
            raise ValueError('Empty part: ' + key)
        x0, y0, x1, y1 = box
        rect = (max(0, x0-4), max(0, y0-4), min(CANVAS[0], x1+4), min(CANVAS[1], y1+4))
        bbox = [v/dim for v, dim in zip(rect, CANVAS * 2)]
        filename = key + '.png'
        (image.crop(rect) if cropped else image).save(target / filename)
        layers.append(dict(id=key, name=label, src=(FOLDER/filename).as_posix(), deformType=kind,
                           cols=grid[0], rows=grid[1], bbox=bbox, cropped=cropped, **extra))

    for zone, label in [('left', '左'), ('center', '中'), ('right', '右')]:
        save('back_'+zone, '后发 · '+label, 'back_hair', (10 if zone == 'center' else 22, 42))
    save('neck', '颈部', 'neck', (22, 30))
    # Preserve the source draw order, including arm overlap under both
    # ornaments. All five parts share the existing rigid upper-body transform.
    save('body_base', '衣领、胸甲、腰带与下摆', 'body_base', (32, 52), ['torso'], material='torso')
    for direction, side, label in [('left', 'L', '左'), ('right', 'R', '右')]:
        save('arm_'+direction, label+'臂与白袖', 'body_base', (16, 46),
             material='sleeve', side=side, parent='body_base')
    for direction, side, label in [('left', 'L', '左'), ('right', 'R', '右')]:
        save('shoulder_'+direction, label+'肩红金饰片', 'body_base', (14, 22),
             material='shoulder', side=side, parent='arm_'+direction)
    save('head_base', '脸部皮肤与耳朵', 'head_base', (48, 54), ['face'])
    layers.append(dict(id='blush', name='脸红', procedural='blush', deformType='blush',
                       surfaceZ=0, cols=18, rows=12, bbox=[.36, .29, .65, .36]))
    for direction, side, label in [('left', 'L', '左'), ('right', 'R', '右')]:
        # Keep each eye's mask, pupil and lid together, in stencil draw order.
        for part, title, grid in [('sclera', '眼白', (20, 16)), ('iris', '虹膜', (14, 14)),
                                  ('lash', '睫毛', (22, 10)), ('closed', '闭眼线', (18, 8))]:
            save('eye_'+direction+'_'+part, label+title, 'eye_'+part, grid, side=side)
        save('brow_'+direction, label+'眉', 'eyebrows', (20, 8), side=side)
    save('mouth_closed', '闭嘴', 'mouth_closed', (16, 8))
    for vowel in 'aoe':
        save('mouth_'+vowel, '口型 '+vowel.upper(), 'mouth_open', (16, 14))
    for direction, side, label in [('left', 'L', '左'), ('right', 'R', '右')]:
        save('front_side_'+side, label+'侧发束', 'front_hair', (18, 42), ['side_'+direction],
             side=side, rootY=point(0, 540)['y'], noAhoge=True)
    save('front_hair', '头顶与刘海', 'front_hair', (40, 38), ['bangs'], rootY=point(0, 200)['y'])
    if parts:
        raise ValueError('Unused assets: ' + ', '.join(parts))
    return layers


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8', newline='\n')


def hashes(base, paths):
    return {p.relative_to(base).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(paths)}


def speech_rig(source):
    # Open-mouth centre, half width/height and corner above centre (pixels
    # on the registered 1024 x 1536 canvas). The shadow below is not a lip.
    def frame(x,y,rx,ry,bend):
        return [x/CANVAS[0],y/CANVAS[1],rx/CANVAS[0],ry/CANVAS[1],bend/CANVAS[1]]

    rig = dict(a=frame(515,541.5,27,15.5,7.5), o=frame(514.5,541,16.5,15,0),
               e=frame(515.5,540,27.5,12,5.5), jaw=.031)
    wav = source/'source'/'demo.wav'
    if hashlib.sha256(wav.read_bytes()).hexdigest() == 'b13da11bdec8961c7b8d0fb9b91c78ee974a807c743a199ce965103380976b0e':
        # Hand-timed vowel targets for the bundled line only. Amplitude
        # still comes from the original 50 Hz WAV envelope.
        rig['cues'] = [
            [.10,.94],[.32,.03],[.47,-.87],                     # 你好
            [.93,-.98],[1.11,.84],[1.34,0],[1.54,.93],[1.74,0],  # 我是亚丝娜
            [2.24,.41],[2.39,0],[2.50,-.84],[2.68,.89],
            [2.90,.55],[3.06,0],[3.17,-.73],[3.33,.96],      # 很高兴见到你
            [3.77,-.97],[3.94,.46],[4.13,.31],[4.26,.97],[4.48,0],
            [4.67,.03],[4.78,.75],[4.90,0],[5.01,-.84],       # 我们可以慢慢聊
            [5.43,.96],[5.67,-.99],[5.82,-.78],[5.94,0],[6.06,.39],
            [6.21,.82],[6.49,-.95],                          # 你说话的时候
            [6.99,-.94],[7.16,-.76],[7.25,.86],[7.42,.4],
            [7.61,.48],[7.92,.94]                            # 我会认真听
        ]
    return rig


def build(source, viewer, work, cropped=True):
    target = viewer / FOLDER
    (work / 'raw').mkdir(parents=True, exist_ok=True)
    layers = make_layers(source, target, cropped)
    cfg = dict(
        id='asuna', name='亚丝娜', rigVersion=2, aspect=CANVAS[0]/CANVAS[1],
        rigidArmor=True, chestOnClothes=False, detachableClothes=False, idleMotionScale=.25,
        headYawGain=.60, headPitchGain=.55,
        headRig=dict(left=dict(cheek=1.02, chin=.98, eye=1.05), right=dict(cheek=.99, chin=1, eye=.98)),
        bodyRig=dict(version=1,handRig=True,legRig=True,dance=['jazz','fan'],
                     manifest='assets/asuna/stage/parts.js'),
        defaults=dict(physChest=0, physCloth=.25, physHair=.55, wind=.08),
        camera=dict(bust=dict(x=0, y=-.11, zoom=1.18), full=dict(x=0, y=0, zoom=.9)),
        interactionHint='轻点脸颊 · 来回摸头<br />拖动额头转头，拨动侧发<br />轻拉肩饰或白袖<br />右键平移 · 滚轮缩放',
        landmarks=landmarks(), garmentRig=garment_rig(), speechRig=speech_rig(source), layers=layers,
        singleNod=True, motionDurations=dict(nod=1.9, tilt=2.6),
        voice=dict(src='assets/asuna/demo.wav', envelope='assets/asuna/demo-envelope.json'),
    )
    for rel in cfg['voice'].values():
        shutil.copyfile(source / 'source' / Path(rel).name, viewer / rel)
    script = 'window.CHARACTERS.unshift(' + json.dumps(cfg, ensure_ascii=False, indent=2) + ');\n'
    (viewer / 'asuna.js').write_text(script, encoding='utf-8', newline='\n')
    write_json(work / 'landmarks.json', cfg['landmarks'])
    write_json(work / 'character.json', cfg)
    textures = [layer for layer in layers if 'src' in layer]
    layout = dict(canvas=CANVAS, layers=[{k: layer[k] for k in ('id', 'cropped', 'bbox')}
                                         for layer in textures])
    write_json(target / 'layout.json', layout)
    compose_registered(target).save(work / 'neutral.png')
    # Independent original reference, under exactly the same affine transform.
    master_path = source / 'source/P00_master.jpg'
    with Image.open(master_path) as original:
        master = normalize(Image.fromarray(chroma_key_green(original)))
    black = Image.new('RGB', CANVAS)
    black.paste(master, mask=master.getchannel('A'))
    black.save(work / 'raw/source_2x3.png')
    inputs = [master_path, source/'parts/rig_manifest.json', *(source/'parts').glob('*.png'),
              *(source / 'source' / Path(rel).name for rel in cfg['voice'].values())]
    outputs = [viewer/'asuna.js', target/'layout.json', *(viewer/l['src'] for l in textures),
               *(viewer/rel for rel in cfg['voice'].values())]
    report = dict(sourceCanvas=SOURCE_SIZE, runtimeCanvas=CANVAS, layers=len(layers),
                  transform=dict(scaleX=CANVAS[0]/SOURCE_SIZE[0], scaleY=CONTENT_H/SOURCE_SIZE[1], padY=PAD_Y),
                  sourceHashes=hashes(source, inputs), outputHashes=hashes(viewer, outputs))
    write_json(work / 'import-report.json', report)
    return cfg


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source', type=Path, default=ROOT/'source/asuna_refined')
    ap.add_argument('--viewer-dir', type=Path, default=ROOT/'viewer')
    ap.add_argument('--work-dir', type=Path, default=ROOT/'work/asuna')
    ap.add_argument('--full-canvas', action='store_true', help='Export uncropped runtime textures for comparison')
    args = ap.parse_args()
    cfg = build(args.source.resolve(), args.viewer_dir.resolve(), args.work_dir.resolve(), not args.full_canvas)
    print(json.dumps(dict(layers=len(cfg['layers']), canvas=CANVAS, contentHeight=CONTENT_H, padY=PAD_Y)))


if __name__ == '__main__':
    main()
