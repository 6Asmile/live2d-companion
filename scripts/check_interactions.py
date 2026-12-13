"""Local pointer regression. Uses bundled artwork, WAV and fixed API fixtures."""
import argparse
import base64
import functools
import json
import math
import os
from pathlib import Path
import time

from playwright.sync_api import sync_playwright

from check_viewer import Quiet, ROOT, save, serve


DESKTOP = dict(width=1910, height=1094)
MOBILE = dict(width=390, height=844)
PROBE = (ROOT/'tests/interaction-probe.js').read_text(encoding='utf8')
SIDES = ('cheek', 'sideHair', 'backHair', 'shoulder', 'sleeve')
TARGETS = [('crown', None)] + [(p, s) for p in SIDES for s in ('L', 'R')] + [
    ('armor', None), ('belt', None), ('blank', None)]
WAIT_LOADED = """window.avatar?.layers.length > 0 &&
    avatar.layers.length === avatar.currentChar.layers.length &&
    !document.querySelector('#open-settings').disabled"""


def fixture(page, url, viewer):
    """Do not read or change host configuration or submit a real chat."""
    env = json.loads((viewer/'assets/asuna/demo-envelope.json').read_text())
    audio = dict(audio=base64.b64encode((viewer/'assets/asuna/demo.wav').read_bytes()).decode(),
                 mime='audio/wav', frames=[frame[0] for frame in env['frames']], rate=env['rate'])
    responses = dict(config=dict(provider='demo', systemSpeech=True), tts=audio,
                     chat={'segments': [dict(text='今天又有新进展啦。', emotion='happy',
                                             gesture='nod', intensity=.5)]})

    def route(r):
        req = r.request
        if req.url.startswith(url+'api/'):
            key = req.url.split('/')[-1]
            if key not in responses or key == 'config' and req.method != 'GET':
                r.abort()
                return
            r.fulfill(json=responses[key])
        elif req.url.startswith((url, 'blob:', 'data:')):
            r.continue_()
        else:
            r.abort()

    page.route('**/*', route)


class Run:
    def __init__(self, browser, url, args, mobile):
        self.url, self.args, self.mobile = url, args, mobile
        self.device = 'touch' if mobile else 'mouse'
        self.path = args.out/self.device
        self.path.mkdir(exist_ok=True, parents=True)
        self.rows, self.errors = {}, []
        self.p = browser.new_page(viewport=MOBILE if mobile else DESKTOP, device_scale_factor=1,
                                  is_mobile=mobile, has_touch=mobile)
        self.cdp = self.p.context.new_cdp_session(self.p) if mobile else None
        self.p.on('pageerror', lambda error: self.errors.append(str(error)))
        self.p.add_init_script('let seed=42; Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)')
        fixture(self.p, url, args.viewer)
        self.fresh()

    def fresh(self):
        self.p.goto(self.url+'?view=bust')
        self.p.wait_for_function(WAIT_LOADED)
        self.p.evaluate(PROBE)
        self.p.wait_for_timeout(440)

    def record(self, name, data, **checks):
        save(self.path/(name+'.json'), data)
        failed = [k for k, ok in checks.items() if not ok]
        self.rows[name] = dict(ok=not failed, failed=failed)
        if failed:
            print(self.device, name, 'FAIL', *failed, flush=True)

    def locate(self, part, side=None, edge=False):
        return self.p.evaluate('p=>ix.locate(p)', [part, side, edge])

    def send(self, event, x, y):
        if self.mobile:
            points = [] if event in ('End', 'Cancel') else [dict(x=x, y=y, id=1)]
            self.cdp.send('Input.dispatchTouchEvent', dict(type='touch'+event, touchPoints=points))
        elif event == 'Start':
            self.p.mouse.move(x, y)
            self.p.mouse.down()
        elif event == 'Move':
            self.p.mouse.move(x, y)
        else:
            self.p.mouse.up()

    def press(self, pos, delay=80, drift=0):
        x, y = pos['x'], pos['y']
        self.p.evaluate('ix.reset()')
        self.send('Start', x, y)
        if drift:
            self.p.wait_for_timeout(20)
            self.send('Move', x+drift, y)
        self.p.wait_for_timeout(delay - (20 if drift else 0))
        held = self.p.evaluate('ix.state()')
        self.send('End', x+drift, y)
        self.p.wait_for_timeout(65)
        return dict(pos=pos, held=held, **self.p.evaluate('ix.read()'))

    def tap_case(self, part, side=None, name=None, delay=80, drift=0, want='tap', edge=False):
        pos = self.locate(part, side, edge)
        data = self.press(pos, delay, pos.get('drift', drift))
        held = data['held']
        active = held.get('active') or {}
        last = data['latest'].get('last') or {}
        blank = part == 'blank'
        checks = dict(
            received=any(e['type']=='pointerdown' for e in data['events']),
            correct_target=(not active and not held['hit']) if blank else
                active.get('part') == part and (not side or active.get('side') == side),
            stable_release=blank or (last.get('part') == part and last.get('kind') == want
                                     and (not side or last.get('side') == side)),
            no_drag=want == 'drag' or not held['head'],
            released=not data['latest']['held'] and not data['latest']['head'],
            no_preset=not data['presets'] and not data['manual'])
        if name and name.startswith('turned-cheek'):
            checks['kept_slider'] = self.p.evaluate("avatar.manualOverride.has('faceX')")
        if part=='cheek' and name is None:
            idx=0 if side=='L' else 1
            checks['near_lid']=any(f['eyes'][idx]+.07<f['eyes'][1-idx] for f in data['frames'])
            checks['look']=any(f['gaze'][0]*(-1 if side=='L' else 1)>.04 for f in data['frames'])
        if edge:
            checks['crossed_boundary'] = 'drift' in pos
        if want == 'hold':
            checks['hold'] = active.get('phase') == 'hold' and (active.get('weight') or 0) > 0
        self.record(name or 'tap-'+part+(side or ''), data, **checks)

    def gestures(self):
        for part, side in TARGETS:
            self.tap_case(part, side)
        self.tap_case('crown', name='hold', delay=650, want='hold')
        for delta in (4, 7, 12):
            kind = 'tap' if delta <= (10 if self.mobile else 6) else 'drag'
            self.tap_case('crown', name='drift-'+str(delta), drift=delta, want=kind)
        self.tap_case('sideHair', 'L', name='edge', edge=True)
        print(self.device, 'A inputs done', flush=True)

    def playback(self, part, side=None, demo=False):
        self.fresh()
        p = self.p
        if demo:
            p.click('#btn-studio')
            p.click('[data-motion="talk"]')
            p.click('#btn-studio')
            p.wait_for_function('ix.speech().demo && ix.speech().demoTime>.19', timeout=4000)
        else:
            p.locator('[data-prompt]').first.click()
            p.wait_for_function('ix.speech().playing && ix.speech().time>.19', timeout=4000)
        pos = self.locate(part, side)
        before = p.evaluate('ix.speech()')
        drag=part in ('sleeve','sideHair')
        if drag:
            x,y=pos['x'],pos['y']
            delta=round(max(23,46*pos['scale']))*(-1 if side=='L' else 1)
            p.evaluate('ix.reset()')
            self.send('Start',x,y)
            for i in range(1,9):
                p.wait_for_timeout(19)
                self.send('Move',x+delta*i/8,y+i*2)
            held=p.evaluate('ix.state()')
            self.send('End',x+delta,y+16)
            p.wait_for_timeout(85)
            data=dict(pos=pos,held=held,**p.evaluate('ix.read()'))
        else:
            data=self.press(pos)
        p.wait_for_timeout(215)
        after = p.evaluate('ix.speech()')
        if demo:
            p.click('#btn-studio')
            p.click('[data-motion="stop"]')
        elif not after['disabled']:
            p.click('#stop-reply')
        p.wait_for_timeout(115)
        stop = p.evaluate('ix.speech()')
        playing, clock = ('demo','demoTime') if demo else ('playing','time')
        audio_rows = [r for r in data['frames'] if r['audioTime'] is not None]
        # The demo and the fixed chat fixture share the bundled WAV envelope.
        matches = [abs(row['mouth']-row['expectedMouth'])<.025 for row in audio_rows
                   if row.get('expectedMouth') is not None]
        self.record(('demo-' if demo else 'chat-')+part+(side or ''),
                    dict(**data, before=before, after=after, stop=stop),
                    advancing=after[playing] and after[clock] > before[clock],
                    no_interrupt=not data['manual'] and not data['presets'] and
                        (demo or after['stopped']==0 and after['state']=='speaking' and not after['disabled']),
                    mouth=any(row['mouth']>.025 for row in data['frames']),
                    dragged=not drag or (any(r.get('phase')=='drag' for r in audio_rows)
                          and (data['held'].get('active') or {}).get('part')==part),
                    envelope=len(matches)>0 and sum(matches)>=.75*len(matches),
                    continuous=all(first['audioTime']<=second['audioTime'] for first,second
                                   in zip(audio_rows,audio_rows[1:])),
                    explicit_stop=not stop[playing] and (demo or stop['disabled'] and stop['state']=='idle'))

    def latency(self):
        p = self.p
        self.fresh()
        p.evaluate('ix.pixel.init()')
        target_ms = 150 if self.mobile else 100
        trials = {}
        # Interleave left and right and start each from the same resting state.
        for n in range(self.args.trials):
            for part, side in TARGETS:
                key = part+(side or '')
                pos = p.evaluate('target=>ix.pixel.arm(target)', [part, side])
                self.send('Start', pos['x'], pos['y'])
                p.wait_for_timeout(80)
                self.send('End', pos['x'], pos['y'])
                p.wait_for_function('ix.pixel.done()', timeout=3500)
                row = p.evaluate('ix.pixel.result()')
                trials.setdefault(key, []).append(row)
            print(self.device, 'pixels', n+1, '/', self.args.trials, flush=True)
        summary = {}
        for key, cases in trials.items():
            part = cases[0]['part']
            def ok(row):
                down = next((e for e in row['events'] if e['type']=='pointerdown'), {})
                hit = down.get('active') or {}
                return down and (not hit if part=='blank' else hit.get('part') == part and
                                 (not row['side'] or hit.get('side')==row['side']))

            def p95(field):
                values = sorted(d[field] for d in cases if field in d)
                return round(values[math.ceil(len(values)*.95)-1], 2) if values else None

            stat = dict(count=len(cases), correct=sum(bool(ok(d)) for d in cases),
                        responses=sum('first' in d for d in cases), p95=p95('first'),
                        readbackP95=p95('firstRead'), limit=target_ms)
            summary[key] = stat
            self.record('latency-'+key, dict(summary=stat, trials=cases),
                        hits=stat['correct']==len(cases),
                        pixels=stat['responses']==(0 if part=='blank' else len(cases)),
                        latency=part=='blank' or stat['p95'] is not None and stat['p95']<=target_ms,
                        readback=part=='blank' or stat['readbackP95'] is not None and
                                 stat['readbackP95']<=target_ms)
        print(self.device, 'P95 ms', {k:v['p95'] for k,v in summary.items()}, flush=True)
        save(self.path/'latencies.json', dict(
            statistic='DOM pointerdown timeStamp to end of render submission of first of two qualifying frames',
            readback='readbackP95 includes gl.readPixels sync time; no physical display scanout measurement',
            controls='No spontaneous blink, breathing, pointer following, idle motion or changing wind phase',
            comparison='DPR 1. Armor-aligned RGB delta >=12 on opaque WebGL pixels, within contact or gaze ROI',
            threshold='three-frame max rest noise plus max(5, 0.3 percent of visible ROI). '
                      'Soft parts must also move their pressed marker >0.12 px at reference scale.',
            results=summary))

    def stroke(self, name, direction, large=False):
        pos = self.locate('crown')
        x, y, scale = pos['x'], pos['y'], pos['scale']
        self.p.evaluate('ix.reset()')
        self.send('Start', x, y)
        px, py = x, y
        distance = 181*scale if large else max(13, 33*scale)
        dx, dy = direction
        steps = 10 if large else 5
        for j in range(1 if large else 6):
            start = time.monotonic()
            for i in range(1, steps+1):
                f = i/steps
                d = distance*(1-f if j%2 else f)
                px, py = round(x+dx*d), round(y+dy*d)
                wait = start+f*(.3 if large else .16)-time.monotonic()
                if wait > 0:
                    self.p.wait_for_timeout(wait*1000)
                self.send('Move', px, py)
        self.p.wait_for_timeout(130)
        held = self.p.evaluate('ix.state()')
        self.send('End', px, py)
        self.p.wait_for_timeout(90)
        data = self.p.evaluate('ix.read()')
        kind = 'drag' if large else 'stroke'
        phases = {frame.get('phase') for frame in data['frames']}
        self.record('path-'+name, dict(pos=pos,held=held,**data),
                    recognized=(held.get('active') or {}).get('phase')==kind,
                    released_as_expected=(data['latest'].get('last') or {}).get('kind')==kind,
                    exclusive=('stroke' in phases) != large and not data['manual'] and not data['presets'],
                    rotation=not large or held['x']*dx>12)
        self.p.wait_for_timeout(600)

    def motion(self):
        self.fresh()
        self.p.evaluate('avatar.toggles.dragFollow=false')
        for name, direction in [('horizontal',(1,0)), ('vertical',(0,1)),
                                ('diagonal',(.707,.707))]:
            self.stroke(name, direction)
        for side, sign in [('L',-1), ('R',1)]:
            self.stroke('sweep-'+side,(sign,0),large=True)
        self.p.evaluate('ix.reset()')
        pos = self.locate('crown')
        t0 = time.monotonic()
        for i in range(5):
            wait = t0 + .18*i - time.monotonic()
            if wait>0:
                self.p.wait_for_timeout(wait*1000)
            self.send('Start', pos['x'], pos['y'])
            self.p.wait_for_timeout(70)
            self.send('End', pos['x'], pos['y'])
        self.p.wait_for_timeout(850)
        data = self.p.evaluate('ix.read()')
        down = [e for e in data['events'] if e['type']=='pointerdown']
        self.record('burst', data, rate=len(down)==5 and down[-1]['t']-down[0]['t']<1000,
                    clean=not data['latest'].get('active') and not data['presets'] and
                          not data['manual'] and not data['latest']['motion'],
                    bounded=all(0 <= (f.get('w') or 0) <= 1.001 for f in data['frames']))
        for side, face in [('L',-22), ('R',22)]:
            self.p.evaluate("""x=>{
              avatar.manualOverride.add('faceX');
              avatar.params.faceX=x;
            }""",face)
            self.p.wait_for_timeout(200)
            self.tap_case('cheek', side, 'turned-cheek-'+side)
            self.p.evaluate("avatar.manualOverride.delete('faceX')")
            self.p.wait_for_timeout(500)
        self.p.evaluate("avatar.triggerMotion('breeze')")
        self.p.wait_for_timeout(1100)
        for side in ('L','R'):
            self.tap_case('sideHair',side,'wind-'+side)
        self.p.evaluate("avatar.triggerMotion('stop'); avatar.applyCameraMode('full')")
        self.p.wait_for_timeout(600)
        for part,side in TARGETS:
            self.tap_case(part,side,'full-'+part+(side or ''))

    def timing(self):
        self.fresh()
        self.p.evaluate('ix.sim.setup()')
        for side, sign in [('L',-1), ('R',1)]:
            traces = []
            for hz, stall in [(60, False),(30, False),(120, False),(165, False),(60, True)]:
                pos = self.p.evaluate('ix.sim.start()')
                self.send('Start',pos['x'],pos['y'])
                trace = self.p.evaluate('cfg=>ix.sim.run(cfg)',[hz,sign,stall])
                self.send('End',pos['x'],pos['y'])
                traces.append(trace)
            checks = {}
            for data in traces:
                tag = str(data['rate'])+('-stall' if data['stall'] else '')
                checks[tag+'-drag'] = data.get('kind')=='drag'
                data['relative'] = {}
                for axis, metrics in data['metrics'].items():
                    base = traces[0]['metrics'][axis]
                    for metric, value in metrics.items():
                        delta = abs(value/base[metric]-1) if value and base[metric] else None
                        data['relative'][axis+'-'+metric] = delta
                        checks[tag+'-'+axis+'-'+metric] = delta is not None and delta<=.10
            self.record('simulation-'+side,dict(traces=traces,
                        notes='Synthetic update rates relative to 60 Hz. Recovery to 5% of peak. No display timing.'),
                        **checks)

    def endings(self):
        self.fresh()
        p = self.p
        for mode in ['zoom','cancel','blur','capture','switch'] + (['second'] if self.mobile else []):
            pos = self.locate('crown')
            x,y = pos['x'],pos['y']
            p.evaluate('ix.reset()')
            self.send('Start',x,y)
            dx = round(64*pos['scale'])
            self.send('Move',x+dx,y)
            p.wait_for_timeout(350)
            hold = p.evaluate('ix.state()')
            checks = dict(captured=hold['held'] and hold['head'])
            if mode=='zoom':
                p.mouse.wheel(0,-120)
                p.wait_for_timeout(315)
                self.send('Move',x+dx+1,y)
                p.wait_for_timeout(100)
                zoom = p.evaluate('ix.state()')
                checks.update(retained=zoom['head'] and zoom['id']==hold['id'],
                              scaled=zoom['zoom']>hold['zoom'],
                              steady=abs(hold['x']-zoom['x'])<1.8)
            elif mode=='switch':
                p.evaluate("avatar.loadCharacter(CHARACTERS.find(c=>c.id!=='asuna').id)")
                checks['changed'] = p.evaluate("avatar.currentChar.id!=='asuna'")
            elif mode=='capture':
                p.evaluate("avatar.canvas.releasePointerCapture(avatar.pointer.pointerId)")
                self.send('Move',x+dx+2,y)
            elif mode=='blur':
                p.evaluate("window.dispatchEvent(new Event('blur'))")
            elif mode=='cancel':
                if self.mobile:
                    self.send('Cancel',x+dx,y)
                else:
                    p.evaluate("""avatar.canvas.dispatchEvent(new PointerEvent('pointercancel',
                         {pointerId:avatar.pointer.pointerId,pointerType:'mouse'}))""")
            elif mode=='second':
                first = dict(x=x+dx,y=y,id=1)
                second = dict(x=x-42,y=y+35,id=2)
                for kind in ['touchStart','touchMove']:
                    self.cdp.send('Input.dispatchTouchEvent',dict(type=kind,touchPoints=[first,second]))
                    second['x'] -= 14
                other = p.evaluate('ix.state()')
                checks['retained'] = other['id']==hold['id'] and other['head']
                self.send('Cancel',x+dx,y)
            p.wait_for_timeout(75)
            if not self.mobile or mode not in ('second','cancel'):
                self.send('End',x+dx,y)
            p.wait_for_timeout(100)
            data = p.evaluate('ix.read()')
            last = data['latest']
            checks['clear'] = not any((last['head'],last['held'],last.get('id'),last['mode'],
                                       *last['pull'], data['presets']))
            if mode!='zoom':
                checks['no_tail'] = not last.get('active') and not last.get('last')
            self.record('end-'+mode,dict(**data,hold=hold),**checks)
            if mode=='switch':
                p.evaluate("avatar.loadCharacter('asuna')")
            if mode=='zoom':
                p.evaluate("avatar.applyCameraMode('bust',true)")
            p.wait_for_timeout(320)

    def attention(self):
        # Hover does not exist on a touch-only screen. Exercise it on desktop.
        self.fresh()
        p = self.p
        pos = self.locate('cheek','R')
        for name,x,y in [('hover',pos['x'],pos['y']), ('away',1800,600)]:
            p.evaluate('ix.reset()')
            p.mouse.move(x,y)
            p.wait_for_timeout(12000)
            data = p.evaluate('ix.read()')
            points = [row['gaze'][0] for row in data['frames'] if
                      row['at']-data['frames'][0]['at']>3000]
            span = max(points)-min(points)
            self.record(name, dict(span=span,**data), gaze_span=span>.07)
        # Hold the chat fixture at a local barrier to make thinking observable.
        p.fill('#chat-input','今天过得如何')
        p.wait_for_timeout(450)
        listen = p.evaluate('ix.speech()')
        pending = []
        p.route('**/api/chat',lambda r:pending.append(r))
        p.locator('#chat-input').press('Enter')
        p.wait_for_function("ix.speech().state==='thinking'")
        p.wait_for_timeout(600)
        think = p.evaluate('ix.speech()')
        pending[0].fulfill(json={'segments':[
            dict(text='好。',emotion='happy',gesture='nod',intensity=.5),
            dict(text='今天也辛苦了，休息一下再继续聊吧。',emotion='caring',gesture='tilt',intensity=.6)]})
        p.wait_for_function('ix.speech().playing')
        first = p.evaluate('ix.speech()')
        p.wait_for_function("document.querySelector('#companion-chat').dataset.segment==='1' && ix.speech().playing",
                            timeout=15000)
        second = p.evaluate('ix.speech()')
        p.click('#stop-reply')
        self.record('states',dict(listen=listen,think=think,first=first,second=second),
                    listening=listen['state']=='listening',thinking=think['state']=='thinking',
                    speaking=first['state']==second['state']=='speaking',
                    stopped=p.evaluate("ix.speech().state==='idle'"))

    def run(self):
        sections = {'inputs','audio'} if self.args.quick else set(self.args.sections.split(','))
        if 'inputs' in sections:
            self.gestures()
        if 'paths' in sections:
            self.motion()
        if 'audio' in sections:
            targets = [('crown',None), ('shoulder','L'), ('blank',None)]
            if not self.args.quick:
                targets.extend([('shoulder','R'),('cheek','L'),('cheek','R'),
                                ('sleeve','L'),('sleeve','R'),('sideHair','L'),('sideHair','R')])
            for part,side in targets:
                self.playback(part, side)
                if not self.args.quick:
                    self.playback(part, side, True)
        if 'endings' in sections:
            self.endings()
        if 'attention' in sections and not self.mobile:
            self.attention()
        if 'timing' in sections and not self.mobile:
            self.timing()
        if 'pixels' in sections:
            self.latency()
        return self.summary()

    def summary(self):
        report = dict(viewport=self.p.viewport_size, errors=self.errors, rows=self.rows,
                      failed=[name for name,row in self.rows.items() if not row['ok']])
        save(self.path/'summary.json', report)
        self.p.close()
        print(self.device, len(self.rows), 'cases,', len(report['failed']), 'failed', flush=True)
        return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--viewer', type=Path, default=ROOT/'viewer')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--quick', action='store_true', help='P1 smoke test only')
    parser.add_argument('--device', choices=['mouse','touch','both'], default='both')
    parser.add_argument('--sections',default='inputs,paths,audio,endings,attention,timing,pixels',
                        help='Comma-separated subset of inputs,paths,audio,endings,attention,timing,pixels')
    parser.add_argument('--trials',type=int,default=10,help='Latency attempts per part and side')
    args = parser.parse_args()
    if args.trials < 1:
        parser.error('--trials must be positive')
    allowed = {'inputs','paths','audio','endings','attention','timing','pixels'}
    if set(args.sections.split(','))-allowed:
        parser.error('unknown --sections filter')
    args.viewer = args.viewer.resolve()
    results = {}
    handler = functools.partial(Quiet,directory=str(args.viewer))
    with serve(handler) as server, sync_playwright() as pw:
        url = f'http://127.0.0.1:{server.server_port}/'
        b = pw.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
            args=['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        for name in ['mouse','touch']:
            if args.device in (name,'both'):
                results[name] = Run(b, url, args, name=='touch').run()
        save(args.out/'interactions.json', dict(browser=b.version, devices=results))
        b.close()
    if any(r['errors'] or r['failed'] for r in results.values()):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
