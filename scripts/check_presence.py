"""Compare fixed-step attention, mood and interruption across viewer revisions.

Use the same Chromium binary, --out path per run and optional --viewer snapshot.
No network model, sound output, synthetic user messages or WebGL timing probes.
"""
import argparse
import functools
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
from unittest.mock import patch

from playwright.sync_api import sync_playwright
import companion_api
from check_viewer import Quiet, ROOT, app, crop, open_page, save

INIT = """async () => {
  const {ConversationDirector} = await import('./conversation-director.mjs');
  const a = avatar;
  const idle = a.currentChar.idleMotionScale;
  probe.freeze();
  // No wall clock, auto-blink, pointer, wind, speech synthesis or random springs.
  a.manualOverride.clear();
  a.currentChar.idleMotionScale = idle;
  a.toggles.dragFollow = false;
  a.cancelInteraction();
  Object.assign(a.params, {
    faceX:0, faceY:0, faceZ:0, bodyX:0, bodyZ:0, eyeL:1, eyeR:1,
    gazeX:0, gazeY:0, brow:0, blush:.15, mouth:0
  });
  if (a.presence) a.presence = new AvatarBehavior.Presence(42);
  const director = new ConversationDirector(a, () => a.time * 1000);
  director.transition('idle');
  window.playCase = ({action, frames, mouth}) => {
    if (action === 'refocus') a.refocus?.();
    else if (action === 'interrupt') director.interrupt();
    else if (action === 'thinking' || action === 'listening') director.transition(action);
    else if (action !== 'idle') {
      director.beginSegment({emotion:action, intensity:.8, gesture:'none'});
      director.mouth(mouth);
    }
    let st;
    const trace = [];
    for (let i = 0; i < frames; i++) {
      director.tick();
      st = a.updateSimulation(1/60);
      trace.push([a.time, a.params.faceX, a.params.faceY, a.params.faceZ,
        st.gazeX, st.gazeY, st.eyeL, st.eyeR, st.brow, st.blush, st.mouth]);
    }
    a.render(st);
    return {
      trace, details:a.presence ? {...a.presence.details} : null,
      target:a.presence ? [a.presence.gazeX, a.presence.gazeY] : null,
      phase:director.state, emotion:director.emotion, webgl:a.gl.getError(),
      flips:probe.inspect().flips
    };
  };
  return {presence:!!a.presence, idleGain:idle, seed:a.presence?.seed, canvas:[a.canvas.width,a.canvas.height],
    layers:a.layers.map(l=>l.id), camera:{...a.cam}, userAgent:navigator.userAgent};
}"""

SCENES = [
    ('idle', 186, 0),
    ('listening', 42, 0),
    ('thinking', 32, 0),
    ('refocus', 17, 0),
    ('neutral', 45, 0),
    ('happy', 45, 0),
    ('caring', 45, 0),
    ('sad', 45, 0),
    ('curious', 45, 0),
    ('surprised', 45, 0),
    ('shy', 45, 0),
    ('happy', 32, .68),
    ('interrupt', 1, 0),
]


def verify(report):
    cases = report['scenes']
    for scene in cases.values():
        if scene['webgl'] or scene['flips']:
            raise AssertionError((scene['action'], scene['webgl'], scene['flips']))
        if any(row[-1] != scene['mouth'] for row in scene['trace']):
            raise AssertionError('mouth did not follow explicit input: ' + scene['action'])
    if not report['presence']:
        return
    if cases['interrupt']['phase'] != 'idle' or cases['interrupt']['target'] != [0,0]:
        raise AssertionError('lingering state after interrupt')
    if abs(cases['thinking']['trace'][-1][4]) < .25 or abs(cases['refocus']['trace'][-1][4]) > .02:
        raise AssertionError('missing or lingering thinking gaze')
    if cases['listening']['trace'][-1][4] < .1:
        raise AssertionError('not attending to the chat')
    if not (cases['happy']['details']['smile'] > 0 > cases['sad']['details']['smile']):
        raise AssertionError('absent mood detail')
    curious = cases['curious']['details']
    if curious['browLiftL'] <= curious['browLiftR']:
        raise AssertionError('missing asymmetric brow lift')


def sampling(page, out):
    """Drive equal 1 s sweeps at different event rates while simulation ticks at 120 Hz."""
    rates = {}
    x, y = page.evaluate('probe.center')
    for hz in (30, 60, 120):
        page.evaluate("""()=>{
          const a=avatar;
          a.cancelInteraction();
          a.currentChar.idleMotionScale=0;
          a.setConversation(null);
          a.manualOverride.clear();
          Object.assign(a.params,{faceX:0,faceY:0,faceZ:0,bodyX:0,bodyZ:0,gazeX:0,gazeY:0,
            eyeL:1,eyeR:1,brow:0,blush:.15,mouth:0});
          a.render(a.updateSimulation(1/120));
        }""")
        page.mouse.move(x, y)
        page.mouse.down()
        rates[hz] = page.evaluate("""hz=>{
          const a=avatar,p=a.pointer,trace=[],inputs=[];
          if(!a.contact||p.hitPart!=="head") throw Error("head not grabbed");
          const start=a.contact.downTime;
          for(let i=1;i<=192;i++){
            if(i<=120 && i%(120/hz)===0){
              const t=i/120,dx=.16*probe.width*t;
              const event=new PointerEvent('pointermove',{
                pointerId:p.pointerId,pointerType:'mouse',buttons:1,
                clientX:p.downX+dx,clientY:p.downY});
              Object.defineProperty(event,'timeStamp',{value:start+t*1000});
              a.canvas.dispatchEvent(event);
              inputs.push([t,dx]);
            }
            const st=a.updateSimulation(1/120);
            trace.push([i/120,st.faceX*30,st.faceZ*180/Math.PI,st.eyeL,st.eyeR,st.blush]);
          }
          return {inputs,trace};
        }""", hz)
        page.mouse.up()
        rates[hz]['releaseX'] = page.evaluate("""()=>{
          for(let i=0;i<72;i++)avatar.updateSimulation(1/120);
          return avatar.params.faceX;
        }""")
    save(out/'sample-rate.json',dict(traceKeys=['time','faceX','faceZ','eyeL','eyeR','blush'],rates=rates))
    for hz, row in rates.items():
        if len(row['inputs']) != hz or abs(row['releaseX']) > 1:
            raise AssertionError(f'input count or release failed at {hz} Hz')
        if row['trace'][-1][1] < 21.5 or max(abs(v[2]) for v in row['trace']) > 3:
            raise AssertionError(f'rotation failed at {hz} Hz')
    for index, limit in [(1,.5),(3,.03),(4,.03),(5,.03)]:
        values = [row['trace'][-1][index] for row in rates.values()]
        if max(values)-min(values) > limit:
            raise AssertionError(f'sample variation in column {index}: {values}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--viewer', type=Path, default=ROOT/'viewer')
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    handler = functools.partial(Quiet, directory=str(args.viewer.resolve()))
    with TemporaryDirectory() as tmp, patch.object(companion_api,'CONFIG_PATH',Path(tmp)/'config.json'), \
            app.ThreadingHTTPServer(('127.0.0.1',0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            browser = pw.chromium.launch(headless=True, executable_path=os.getenv('VIEWER_CHROME') or None,
                                         args=['--enable-unsafe-swiftshader'])
            page = open_page(browser, f'http://127.0.0.1:{server.server_port}/?view=bust')
            report = page.evaluate(INIT)
            report['traceKeys'] = ['time','faceX','faceY','faceZ','gazeX','gazeY',
                                   'eyeL','eyeR','brow','blush','mouth']
            report['scenes'] = {}
            for action, frames, mouth in SCENES:
                case = dict(action=action,frames=frames,mouth=mouth)
                name = 'speaking' if mouth else action
                result = page.evaluate('c=>playCase(c)',case)
                report['scenes'][name] = {**case,**result}
                page.screenshot(path=out/(name+'.png'),clip=crop(page))
            save(out/'presence.json',report)
            sampling(page,out)
            browser.close()
            verify(report)
            print('Verified', len(report['scenes']), 'scenes. Presence enabled:', report['presence'])
        finally:
            server.shutdown()


if __name__ == '__main__':
    main()
