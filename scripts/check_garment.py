"""Playwright checks of the split upper-body rig using real mouse input."""
import argparse
import functools
import os
from pathlib import Path
import time

from playwright.sync_api import sync_playwright

from check_viewer import PROBE, ROOT, Quiet, open_page, save, serve


def move(page, start, stop, duration, steps):
    before = time.monotonic()
    for i in range(1, steps+1):
        t = i/steps
        time.sleep(max(0, before+t*duration-time.monotonic()))
        page.mouse.move(*(a+(b-a)*t for a, b in zip(start, stop)))


def maxima(frames, channel='local'):
    return {name: max(f[channel][name] for f in frames)
            for name in frames[0][channel]}


def marker_times(frames):
    """Peak relative to pointerdown, sustained settling relative to pointerup."""
    active = [f for f in frames if f['downAt'] is not None]
    tail = [f for f in active if f['releaseAt'] is not None]
    if not tail:
        raise AssertionError('Missing pointer release or post-release frames')
    result = {}
    for key in active[0]['local']:
        peak = max(active, key=lambda f: f['local'][key])
        last = max((i for i, f in enumerate(tail) if f['local'][key] > .25), default=-1)
        settled = None
        if last+1 < len(tail):
            first = tail[last+1]
            if tail[-1]['t']-first['t'] >= 100:
                settled = 0 if last < 0 else round(first['t']-first['releaseAt'], 2)
        result[key] = dict(peakXY=peak['localXY'][key], peakAtMs=round(peak['t']-peak['downAt'], 2),
                           settledMs=settled, finalXY=tail[-1]['localXY'][key])
    return result


def capture(page, out):
    page.set_viewport_size(dict(width=1910, height=1094))
    page.evaluate('''()=>{
        avatar.params.wind=0;
        avatar.currentChar.idleMotionScale=0;
        Object.assign(avatar.toggles,{autoBlink:false,dragFollow:false,breathing:false});
        avatar.resize();
    }''')
    page.wait_for_timeout(500)
    page.evaluate(PROBE)
    page.evaluate((ROOT/'tests/garment-probe.js').read_text(encoding='utf-8'))
    report = page.evaluate('''()=>({...fabric.info,browser:navigator.userAgent,
        viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,wind:avatar.params.wind})''')
    report['cases'] = {}
    report['measurement'] = dict(
        localXY='CSS px, right and down positive. Current minus same frame without contact or cloth inertia.',
        physicsXY='Current minus same frame with contact and pCloth=0.',
        peakAtMs='Time from pointerdown to maximum local distance.',
        settledMs='Time after pointerup to remain within 0.25 CSS px through the last frame for at least 100 ms.')
    problems = []
    trace = {}
    cx, cy = page.evaluate('probe.center')
    for side, direction in [('L', -1), ('R', 1)]:
        for kind, marker in [('shoulder', 'plate'+side), ('sleeve', 'fold'+side), ('turn', 'plate'+side)]:
            name = kind+side
            if kind == 'turn':
                start = [cx, cy]
            else:
                target = page.evaluate('n=>fabric.target(n)', marker)
                if target.get('part') != kind or target.get('id') != target.get('hit'):
                    raise AssertionError(f'Expected {kind} at visible marker, got {target}')
                start = target['xy']
            page.mouse.move(*start)
            page.evaluate('fabric.begin()')
            page.mouse.down()
            if kind == 'turn':
                right = [cx+181*direction, cy-45]
                move(page, start, right, .30, 15)
                page.wait_for_timeout(570)
                move(page, right, [cx-186*direction, cy-37], .14, 7)
                page.mouse.up()
            else:
                move(page, start, [start[0]+68*direction, start[1]-61], .25, 12)
                page.wait_for_timeout(300)
            snap = page.evaluate('n=>fabric.snapshot(n)', marker)
            page.screenshot(path=out/f'{name}.png',
                            clip=dict(x=round(cx)-320, y=492, width=640, height=550))
            if kind != 'turn':
                page.mouse.up()
            page.wait_for_timeout(1250)
            frames = page.evaluate('fabric.end()')
            trace[name] = frames
            row = report['cases'][name] = dict(
                n=len(frames), peak=maxima(frames), physics=maxima(frames, 'physics'),
                high=maxima(frames, 'high'), direct=maxima(frames, 'direct'),
                timing=marker_times(frames),
                strain=max(f['strain'] for f in frames), flips=sum(bool(f['flips']) for f in frames), **snap)
            peak = row['peak']
            # Compare the same mark with opposite-side input. Absolute shoulder
            # displacement on screen also contains the rigid torso's movement.
            if kind != 'turn':
                tag = marker[:-1]
                opposite = tag+('R' if side == 'L' else 'L')
                if not any(f.get('part') == kind and f.get('phase') == 'drag' for f in frames):
                    problems.append(f'{name} lost contact')
                if peak[marker] <= 2*peak[opposite]:
                    problems.append(f'{name} not selective')
                if snap['pixels'] < 50 or snap['marker'].get('hit') != snap['marker']['id']:
                    problems.append(f'{name} no visible motion')
                checks = [marker]
            else:
                checks = ['plateL', 'plateR', 'foldL', 'foldR']
                for key in checks:
                    if not row['high'][key] > row['physics'][key] > row['direct'][key]:
                        problems.append(f'{name} strength control {key}')
            for key in checks:
                lo, hi = (2, 6) if key.startswith('plate') else (1, 4)
                if not lo <= peak[key] <= hi:
                    problems.append(f'{name} {key}: {peak[key]} px')
                if row['timing'][key]['settledMs'] is None:
                    problems.append(f'{name} {key} did not settle')
            if any(peak[k] > .1 for k in ('attachmentL', 'attachmentR', 'armpitL', 'armpitR',
                                         'collar', 'armor', 'buckle')):
                problems.append(f'{name} rigid anchor changed')
            if row['flips'] or row['detached'] or row['error'] or row['strain'] > .1:
                problems.append(f'{name} render or mesh error')
            if any(v['missing'] or v['added'] or v['inside'] < 5000 for v in row['holes'].values()):
                problems.append(f'{name} shoulder mask {row["holes"]}')
            print(name, 'peak px', {k: peak[k] for k in checks}, 'visible', row['pixels'], flush=True)
    # Track the visible pleated panel in full view. Its local UV is independent
    # of the rigid buckle and the cropped upper tunic.
    page.evaluate("avatar.applyCameraMode('full',true)")
    page.wait_for_timeout(180)
    target = page.evaluate("fabric.target('hem')")
    if target.get('part') != 'hem':
        raise AssertionError(f'Hem marker obscured: {target}')
    x, y = target['xy']
    page.mouse.move(x, y)
    page.evaluate('fabric.begin()')
    page.mouse.down()
    move(page, (x, y), (x-54, y-32), .25, 10)
    page.wait_for_timeout(300)
    snap = page.evaluate("fabric.snapshot('hem')")
    page.screenshot(path=out/'hem.png', clip=dict(x=round(cx)-320, y=510, width=640, height=540))
    page.mouse.up()
    page.wait_for_timeout(700)
    trace['hem'] = page.evaluate('fabric.end()')
    peak = maxima(trace['hem'])
    report['cases']['hem'] = dict(n=len(trace['hem']), peak=peak, timing=marker_times(trace['hem']), **snap)
    if (peak['hem'] <= 1 or peak['buckle'] > .1 or snap['pixels'] < 50 or snap['error']
            or report['cases']['hem']['timing']['hem']['settledMs'] is None
            or snap['detached'] or any(f['flips'] or f['strain'] > .1 for f in trace['hem'])
            or any(v['missing'] or v['added'] for v in snap['holes'].values())):
        problems.append('hem or buckle')
    report['problems'] = problems
    save(out/'garment.json', report)
    save(out/'garment-frames.json', trace)
    if problems:
        raise AssertionError(problems)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--viewer', type=Path, default=ROOT/'viewer')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    handler = functools.partial(Quiet, directory=str(args.viewer.resolve()))
    with serve(handler) as server, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.getenv('VIEWER_CHROME') or None,
                                     args=['--enable-unsafe-swiftshader'])
        page = open_page(browser, f'http://127.0.0.1:{server.server_port}/?view=bust')
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        capture(page, args.out)
        browser.close()
        if errors:
            raise AssertionError(errors)


if __name__ == '__main__':
    main()
