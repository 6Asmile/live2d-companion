"""Compare visible neck pixels in the same six poses across viewer builds."""
import argparse
import functools
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from check_viewer import PROBE, ROOT, Quiet, open_page, save, serve


VIEWPORT = dict(width=1910, height=1094)
POSES = {
    f'x{x}_y{y}': dict(faceX=x, faceY=y, faceZ=-1.19 * (x / 22), bodyX=3.52 * (x / 22))
    for y in (0, 18) for x in (-22, 0, 22)
}

MEASURE = """pose => {
  const a = avatar, gl = a.gl, canvas = a.canvas;
  const rect = canvas.getBoundingClientRect();
  const neck = a.layers.find(l => l.id === 'neck');
  if (!neck?.visible || !gl.getContextAttributes().alpha) throw Error('Expected neck layer and alpha');
  probe.frame(pose);
  const st = a.updateSimulation(1/60);
  const original = a.layers.map(l => l.visible), shadows = a.rigOptions.shadows;
  const w = 320, h = 320;
  const left = Math.round(probe.center[0] - rect.left - w/2);
  const top = Math.round(probe.center[1] - rect.top - 40);
  const read = visible => {
    neck.visible = visible;
    a.render(st);
    const rgba = new Uint8Array(4*w*h);
    gl.readPixels(left, canvas.height-top-h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL read failed');
    return rgba;
  };
  // Remove the opaque backdrop and shadow passes, preserving all foreground
  // occlusion. Evaluate both frames at exactly the same simulation time.
  a.layers.slice(0, a.layers.indexOf(neck)).forEach(l => l.visible = false);
  a.rigOptions.shadows = false;
  const off = read(false), on = read(true);
  const columns = Array(w).fill(0);
  let area = 0, low = h, high = -1;
  for (let y=0; y<h; ++y) for (let x=0; x<w; ++x) {
    const alpha = 4*((h-1-y)*w+x)+3;
    if (on[alpha]-off[alpha] < 128) continue;
    columns[x]++;
    area++;
    low = Math.min(low,y);
    high = Math.max(high,y);
  }
  if (!area || columns[0] || columns[w-1] || !low || high===h-1)
    throw Error('Missing neck or measurement window clipped');
  a.layers.forEach((l,i) => l.visible = original[i]);
  a.rigOptions.shadows = shadows;
  a.render(st);
  // Use the neck landmark at the collar, not the center of the exposed skin,
  // which moves sideways as the chin turns.
  const {points, flips} = probe.inspect();
  const cx = Math.floor(canvas.width/2 + canvas.height*(a.cam.x + a.charPos.x)
    + (points.neck[0]/1024 - .5)*probe.width);
  const width = columns.filter(n => n > 0).length;
  return {area, width, mean: +(area/width).toFixed(2), center: columns[cx-left],
    max: Math.max(...columns), centerX: cx+rect.left, top: top+low+rect.top,
    bottom: top+high+rect.top, flips};
}"""


def capture(page, out, verify=False):
    page.set_viewport_size(VIEWPORT)
    page.evaluate('() => {probe.freeze(); avatar.resize()}')
    page.evaluate(PROBE)
    cx, cy = page.evaluate('probe.center')
    clip = dict(x=round(cx)-230, y=round(cy)-215, width=460, height=465)
    report = dict(viewport=VIEWPORT, browser=page.evaluate('navigator.userAgent'), poses={})
    for name, pose in POSES.items():
        result = page.evaluate(MEASURE, pose)
        report['poses'][name] = dict(pose=pose, **result)
        print(name, result, flush=True)
        page.screenshot(path=out/f'{name}.png', clip=clip)
    save(out/'neck.json', report)
    if any(row['flips'] for row in report['poses'].values()):
        raise AssertionError('Inverted triangles, see neck.json')
    if verify:
        poses = report['poses']
        neutral = poses['x0_y0']
        if not 10 <= neutral['center'] <= 18:
            raise AssertionError(f'Unexpected neutral neck height: {neutral}')
        for name, row in poses.items():
            if row['center'] > 36 or row['max'] > 45 or row['area'] > 2 * neutral['area']:
                raise AssertionError(f'Excessive neck exposure at {name}: {row}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--viewer', type=Path, default=ROOT/'viewer')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--verify', action='store_true', help='Check calibrated limits at 1910x1094, DPR 1')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    handler = functools.partial(Quiet, directory=str(args.viewer.resolve()))
    with serve(handler) as server, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.getenv('VIEWER_CHROME') or None,
                                     args=['--enable-unsafe-swiftshader'])
        page = open_page(browser, f'http://127.0.0.1:{server.server_port}/?view=bust')
        capture(page, args.out, args.verify)
        browser.close()


if __name__ == '__main__':
    main()
