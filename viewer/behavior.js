// Input is expressed in character UV units. Capture scale at pointer-down so
// camera easing and page layout changes do not feed back into the head pose.
(() => {
  'use strict';
  const smooth = (dt, tau) => -Math.expm1(-dt / tau);
  function turn(start, delta, limit) {
    const room = Math.max(0, limit - Math.sign(delta) * start);
    if (!room) return start;
    const s = Math.min(1, Math.abs(delta)/room);
    // Linear around zero, with a horizontal tangent at the end stop.
    return start + Math.sign(delta) * room * s * (1 + s * (1 - s));
  }

  class HeadDrag {
    constructor(params, height, aspect, time) {
      this.height = Math.max(1, height);
      this.width = this.height * aspect;
      this.start = { ...params };
      this.prevTime = this.nextTime = time;
      this.previous = this.extreme = this.direction = this.reversals = 0;
      this.lastTurn = this.lastFeedback = -Infinity;
      this.petting = true;
      this.x = params.faceX;
      this.y = params.faceY;
      this.z = params.faceZ;
    }

    move(px, py, time) {
      const dx = px / this.width, dy = py / this.height;
      this.x = turn(this.start.faceX, dx * 140, 22);
      this.y = turn(this.start.faceY, -dy * 130, 18);
      this.z = this.start.faceZ - 1.6 * Math.tanh(dx * 6);
      // A long sweep cannot turn into a stroke when the pointer comes back.
      if (Math.abs(dx) > .065 || Math.abs(dy) > .05) this.petting = false;
      if (!this.petting || time <= this.prevTime) return false;
      if (time - this.prevTime > 350) {
        this.nextTime = time;
        this.direction = this.reversals = 0;
        this.extreme = this.previous;
      }
      let feedback = false;
      // Resample the pointer trajectory at 60 Hz. Only sustained short strokes
      // with two reversals and a minimum amplitude can trigger feedback.
      for (; this.nextTime <= time; this.nextTime += 1000/60) {
        const frac = (this.nextTime - this.prevTime) / (time - this.prevTime);
        const x = this.previous + frac * (dx - this.previous);
        if ((x - this.extreme) * this.direction > 0) this.extreme = x;
        if (Math.abs(x - this.extreme) < .018) continue;
        const elapsed = this.nextTime - this.lastTurn;
        this.reversals = elapsed > 55 && elapsed < 480 ? this.reversals + 1 : 0;
        this.lastTurn = this.nextTime;
        this.direction = Math.sign(x - this.extreme);
        this.extreme = x;
        if (this.reversals >= 2 && this.nextTime - this.lastFeedback > 420) {
          this.lastFeedback = this.nextTime;
          this.reversals = 0;
          feedback = true;
        }
      }
      this.prevTime = time;
      this.previous = dx;
      return feedback;
    }
  }

  const DETAIL_KEYS = ['browLiftL','browLiftR','browTiltL','browTiltR',
    'browArchL','browArchR','smile'];

  // The director sets a sparse semantic pose once per sentence. The simulation
  // owns time and the seeded sequence of fixation targets between sentences.
  class Presence {
    constructor(seed = 0x7842ac16) {
      this.seed = seed >>> 0;
      this.details = {};
      this.targets = {};
      this.transition(null);
    }

    random() {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
      return this.seed / 4294967296;
    }

    transition(value) {
      const phase = value?.state || 'idle';
      if (phase !== this.phase || !value) {
        this.elapsed = this.energy = this.gazeX = this.gazeY = 0;
        this.refocused = false;
        this.away = false;
        this.remaining = 2 + this.random() * 1.8;
        this.lookSide = this.random() < .5 ? -1 : 1;
        this.phase = phase;
      }
      for (const key of DETAIL_KEYS) {
        const v = value?.pose?.[key];
        this.targets[key] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
        if (!value) this.details[key] = 0;
      }
    }

    step(dt, mouth, mobile, idleGain) {
      this.elapsed += dt;
      const follow = smooth(dt, .145);
      this.energy += (mouth - this.energy) * follow;
      for (const key of DETAIL_KEYS) {
        this.details[key] += (this.targets[key] - this.details[key]) * follow;
      }
      if (this.phase === 'idle') {
        if (!idleGain) {
          this.gazeX = this.gazeY = 0;
        } else if ((this.remaining -= dt) <= 0) {
          this.away = !this.away;
          if (this.away) {
            const side = this.random() < .5 ? -1 : 1;
            this.gazeX = side * (.12 + this.random() * .13);
            this.gazeY = this.random() * .19 - .08;
            this.remaining += .42 + this.random() * .64;
          } else {
            this.gazeX = this.gazeY = 0;
            this.remaining += 2.5 + this.random() * 3.2;
          }
        }
      } else if (this.phase === 'listening') {
        this.gazeX = mobile ? .02 : .19;
        this.gazeY = mobile ? -.20 : -.08;
      } else if (this.phase === 'thinking' && !this.refocused && this.elapsed < 1.25) {
        this.gazeX = this.lookSide * .34;
        this.gazeY = .21;
      } else {
        this.gazeX = this.gazeY = 0;
      }
    }
  }

  const api = {HeadDrag, smooth, Presence};
  if (typeof module !== 'undefined') module.exports = api;
  else window.AvatarBehavior = api;
})();
