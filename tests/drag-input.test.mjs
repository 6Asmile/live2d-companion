import test from 'node:test';
import assert from 'node:assert/strict';
import behavior from '../viewer/behavior.js';

const {HeadDrag, smooth} = behavior;
const rest = {faceX:0, faceY:0, faceZ:0};

function replay(samples, path, duration=1000, params=rest) {
  const drag = new HeadDrag(params, 1500, 2/3, 0);
  const events = [];
  for (let n=1; n<=samples; n++) {
    const [u,v] = path(n/samples);
    if (drag.move(u*1000, v*1500, n*duration/samples)) events.push(n*duration/samples);
  }
  return {drag, events};
}

test('head sweep preserves horizontal range without a petting reaction', () => {
  for (const direction of [-1,1]) for (const steps of [1,16,30,60,96,120,300]) {
    const {drag,events} = replay(steps,t=>[direction*.16*t,0]);
    assert.equal(drag.x, direction*22);
    assert.equal(drag.y, 0);
    assert.ok(Math.abs(drag.z)<3);
    assert.deepEqual(events, []);
  }
});

test('drag starts at the captured pose even at manual extremes and zoom changes', () => {
  for (const faceX of [-30,-12,0,12,30]) {
    const start = {faceX, faceY:-7, faceZ:2};
    const drag = new HeadDrag(start, 1000, .7, 10);
    drag.move(0, 0, 12);
    assert.deepEqual([drag.x,drag.y,drag.z],[faceX,-7,2]);
    drag.move(70, -240, 120);
    assert.ok(drag.x >= faceX && drag.x <= Math.max(22, faceX));
    assert.equal(drag.y, 18);
    assert.equal(replay(30,t=>[-.6*t,0],1000,start).drag.x, Math.min(-22,faceX));
    const zoomed = new HeadDrag(start, 2000, .7, 10);
    zoomed.move(140, -480, 120);
    assert.deepEqual([drag.x,drag.y,drag.z],[zoomed.x,zoomed.y,zoomed.z]);
  }
});

test('short strokes require sustained reversals independent of input frequency', () => {
  const small = t=>[.035*Math.sin(4*Math.PI*t),0];
  const reference = replay(120,small);
  assert.equal(reference.events.length, 2);
  for (const rate of [30,60,120]) {
    const result = replay(rate,small);
    assert.equal(result.events.length,reference.events.length);
    result.events.forEach((t,i)=>assert.ok(Math.abs(t-reference.events[i])<=35));
    assert.deepEqual(replay(rate,t=>[.15*Math.sin(4*Math.PI*t),0]).events,[]);
    assert.deepEqual(replay(rate,t=>[.003*Math.sin(4*Math.PI*t),0]).events,[]);
    assert.deepEqual(replay(rate,t=>[.04*Math.sin(Math.PI*t),0]).events,[]);
  }
});

test('step response is independent of frame rate and converges within 600 ms', () => {
  for (const hz of [30,60,120]) {
    const gaze=smooth(1/hz,.053),head=smooth(1/hz,.108),body=smooth(1/hz,.215);
    assert.ok(gaze>head && head>body);
    let angle=22;
    for (let frame=1;frame<=.6*hz;frame++) angle *= 1-head;
    assert.ok(Math.abs(angle-22*Math.exp(-.6/.108))<1e-10);
    assert.ok(angle<1);
  }
});
