"""Exercise the viewer over loopback. All browser contexts are temporary.
Model and voice POSTs are intercepted. The RTC peer, USB mic and audio are
local simulations. This check never contacts a cloud provider.
"""
from __future__ import annotations
import argparse
import json
import math
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests' / 'daily_browser'))


def pointer_checks(browser, out):
    from inputs import batch, setup, launch
    from circles import turn
    results = {}
    for device in ('mouse', 'touch'):
        rows = batch(browser, device == 'touch', 'full')
        assert len(rows) == 30
        for item in rows:
            assert not item.get('miss'), item
            part, frames = item['part'], item['frames']
            if part != 'blank':
                assert frames[0].get('part') == part, (part, frames[0])
            else:
                assert abs(item['drag'][4]) > (45 if device == 'touch' else 90)
            assert all(t['under'] and t['gl'] == 0 for t in frames)
            assert item['final']['under'] and not item['final']['gl']
            if part in ('sideHair', 'backHair', 'hem'):
                assert abs(item['drag'][0]) > (24 if device == 'touch' else 48), item['drag']
            if part == 'belt':
                last = item['final']
                assert abs(last['x']) > (35 if device == 'touch' else 66), last
                assert abs(last['pan']) < 1
                assert abs(last['right'] - last['left'] - 254.4) < 1
            if part in ('thigh', 'knee', 'shoe'):
                assert max(t['reach'] for t in frames) > 36
        results[device] = len(rows)
    turns = []
    page = launch(browser, 1910, 1094, lock=True)
    try:
        for side in ('L', 'R'):
            for part, outfit in [('hand', 'knight'), ('forearm', 'sailor'), ('shoulder', 'sport')]:
                result = turn(page, side, part, outfit)
                assert result
                f = result['frames']
                for index, frame in enumerate(f):
                    assert (-23.001 <= frame['upper'] <= 139.001 and frame['flex'] <= 142.01 and
                            abs(frame['wristAngle']) <= 34.01 and frame['under'] and frame['gl'] == 0), (
                                side, part, index, frame)
                angles = [f[0]['beta']]
                for state in f[1:]:
                    angles.append(angles[-1] + math.remainder(state['beta']-angles[-1], math.tau))
                assert max(angles)-min(angles) < math.tau
                turns.append(result)
        assert not page.audit, page.audit
    finally:
        page.close()
    (out / 'circles.json').write_text(json.dumps(turns, ensure_ascii=False), encoding='utf-8')
    results['orbitSamples'] = sum(len(t['frames']) for t in turns)
    results['shoulderDegrees'] = [round(fn(f['upper'] for t in turns for f in t['frames']), 1) for fn in [min, max]]
    taps = 0
    for touch in (False, True):
        p = launch(browser, 390 if touch else 1460, 844 if touch else 921, touch=touch, lock=True)
        try:
            if touch:
                cdp = p.context.new_cdp_session(p)
            for side in ('R', 'L'):
                for gear, part, action, hold in [
                    ('knight', 'hand', 'wave', False), ('sailor', 'hand', 'promise', True),
                    ('sport', 'shoe', 'tap', False), ('knight', 'shoe', 'ankle', True),
                    ('sailor', 'knee', 'knee', False), ('sport', 'shoulder', 'salute', False),
                    ('knight', 'forearm', 'sleeve', False), ('sailor', 'sideHair', 'braid', False),
                    ('sport', 'cheek', 'smile', False)]:
                    spot = p.evaluate(setup, [gear, part, side, 'full'])
                    assert not spot.get('miss'), spot
                    x, y = spot['x'], spot['y']
                    if touch:
                        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y, 'id': 1}]})
                    else:
                        p.mouse.move(x, y)
                        p.mouse.down()
                    p.evaluate('ticker(35)' if hold else 'ticker(2)')
                    if touch:
                        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
                    else:
                        p.mouse.up()
                    response = p.evaluate('ticker(8)')
                    assert response['action'] == action, (touch, side, part, spot.get('layer'), action, response['action'])
                    taps += 1
            assert not p.audit, p.audit
        finally:
            p.close()
    results['clickAndHold'] = taps
    return results


def layout(browser):
    from preview import launch, shot
    from checkframes import measure
    tests = []
    for w, h in [(1460, 921), (390, 844), (800, 910), (1220, 763), (1910, 1094), (360, 693), (844, 390)]:
        p = launch(browser, w, h, touch=w < 680)
        p.set_default_timeout(6200)

        def open_controls():
            if not p.locator('#stage-actions').is_visible():
                p.locator('#open-acts').click()
        try:
            p.wait_for_function('window.DailyFitting && document.querySelector("#ptt")')
            open_controls()
            p.locator('button[data-page=clothes]').click()
            p.locator('button[data-outfit=sailor]').click()
            p.wait_for_function("avatar.stage.outfit==='sailor'")
            shot(p, 'ui-'+str(w)+'-wardrobe')
            p.locator('button[data-page=actions]').click()
            p.locator('#daily-hold').check()
            p.locator('button[data-gesture=peace]').click()
            p.wait_for_function("avatar.stage.arms.L.shape==='peace'")
            p.wait_for_timeout(730)
            shot(p, 'ui-'+str(w)+'-held')
            open_controls()
            p.locator('button[data-page=feel]').click()
            p.locator('#stage-reduced').check()
            assert p.evaluate('avatar.stage.quiet')
            p.locator('#daily-defaults').click()
            p.keyboard.press('Escape')
            p.locator('#daily-reset').click()
            assert not p.evaluate('avatar.stage.action')
            assert not p.audit, p.audit
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        finally:
            p.close()
        p = launch(browser, w, h, touch=w < 680, lock=True)
        try:
            failures = []
            total = 0
            for cam in ('full', 'hands'):
                for side in ('L', 'R'):
                    bad, coverage = p.evaluate(measure, [cam, side])
                    if bad:
                        failures.append([cam, side, bad])
                    total += len(coverage)
            assert not failures, (w, failures)
            assert not p.audit
            print(w, h, total, 'framing cases passed', flush=True)
            tests.append({'width': w, 'height': h, 'framing': total})
        finally:
            p.close()
    return tests


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--port', type=int, default=8937)
    ap.add_argument('--out', type=Path, default=ROOT/'work'/'daily-check')
    cases = ('fitting', 'pointer', 'voice', 'layout', 'surfaces', 'continuity', 'drawer', 'recovery',
             'fabric', 'palms', 'pressure', 'lighting', 'portrait', 'profile', 'acting', 'arms',
             'textures', 'graphics', 'sync', 'dialogue')
    ap.add_argument('--only', choices=(*cases, 'silhouettes', 'all'), default='all')
    args = ap.parse_args()
    os.environ['DAILY_QA_PORT'] = str(args.port)
    out = args.out.resolve()
    os.environ['DAILY_QA_OUT'] = str(out)
    os.chdir(ROOT)
    from preview import launch
    import voice
    import fitting
    report = {'cloudRequests': False, 'mic': 'emulated', 'audioOutput': 'virtual',
              'browser': 'Chromium', 'render': 'WebGL'}
    with sync_playwright() as api:
        # Muting alone may leave a decoded clip stuck at currentTime=0
        # on hosts without an output device. Use Chromium's silent sink.
        # Keep the actual WAV decoder, media clock and lip sync assertions.
        browser = api.chromium.launch(executable_path=os.environ.get('VIEWER_CHROME') or None,
              args=['--mute-audio', '--disable-audio-output', '--enable-unsafe-swiftshader',
                    '--autoplay-policy=no-user-gesture-required',
                    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        try:
            for case in cases if args.only == 'all' else (args.only,):
                if case == 'fitting':
                    page = launch(browser)
                    fitting.check(page)
                    page.close()
                    report['fitting'] = 'ok'
                elif case == 'pointer':
                    report[case] = pointer_checks(browser, out)
                elif case == 'lighting':
                    import lighting
                    report[case] = lighting.check(browser, out)
                elif case == 'portrait':
                    import portrait
                    report[case] = portrait.check(browser, out)
                elif case == 'profile':
                    import side_views
                    report[case] = side_views.check(browser, out)
                elif case == 'acting':
                    import acting
                    report[case] = acting.check(browser, out)
                elif case == 'arms':
                    import arm_path
                    report[case] = arm_path.check(browser, out)
                elif case == 'textures':
                    import texture_loading
                    report[case] = texture_loading.check(browser)
                elif case == 'graphics':
                    import graphics
                    report[case] = graphics.check(browser)
                elif case == 'sync':
                    import speech_sync
                    report[case] = speech_sync.check(browser, out)
                elif case == 'dialogue':
                    import dialogue
                    report[case] = dialogue.check(browser)
                elif case == 'pressure':
                    import pressure
                    report[case] = pressure.check(browser, out)
                elif case == 'palms':
                    import palms
                    report[case] = palms.check(browser, out)
                elif case == 'fabric':
                    import fabric
                    report[case] = fabric.check(browser)
                elif case == 'drawer':
                    import drawer
                    report[case] = drawer.check(browser)
                elif case == 'recovery':
                    import recovery
                    report[case] = recovery.check(browser)
                elif case == 'continuity':
                    from continuity import collect
                    report[case] = collect(browser, args.port, out)
                elif case == 'surfaces':
                    from surfaces import check
                    report[case] = check(browser, out)
                elif case == 'silhouettes':
                    from surfaces import check_silhouettes
                    report[case] = check_silhouettes(browser, out)
                elif case == 'layout':
                    report[case] = layout(browser)
                else:
                    voice.test(browser)
                    report['voice'] = 'fake mic, PCM, loopback WebRTC and track cleanup'
                (out/('report-'+args.only+'.json')).write_text(json.dumps(report, indent=2), encoding='utf-8')
                print(case, 'OK', flush=True)
        finally:
            browser.close()


if __name__ == '__main__':
    main()

