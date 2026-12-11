(() => {
  'use strict';

  // =========================================================
  // 1. 工具数学函数
  // =========================================================
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const gauss2D = (dx, dy, rx, ry) => {
    const nx = dx / (rx || 1e-6);
    const ny = dy / (ry || 1e-6);
    return Math.exp(-0.5 * (nx * nx + ny * ny));
  };
  const softLimit = (val, limit) => Math.tanh(val / (limit || 1e-5)) * limit;

  class Spring1D {
    constructor(stiffness = 120, damping = 10, maxVal = 1.5) {
      this.x = 0;
      this.v = 0;
      this.stiffness = stiffness;
      this.damping = damping;
      this.maxVal = maxVal;
    }
    step(target, impulse, dt) {
      const a = (target - this.x) * this.stiffness - this.v * this.damping + impulse;
      this.v += a * dt;
      this.x += this.v * dt;
      this.x = clamp(this.x, -this.maxVal, this.maxVal);
      return this.x;
    }
    reset() {
      this.x = 0;
      this.v = 0;
    }
  }

  // =========================================================
  // 2. WebGL2 渲染管线
  // =========================================================
  const VERT_SRC = `#version 300 es
  precision highp float;
  layout(location = 0) in vec2 a_pos;
  layout(location = 1) in vec2 a_uv;
  uniform vec2 u_resolution;
  uniform vec2 u_camOffset;
  uniform float u_camZoom;
  uniform vec2 u_charAspect;
  out vec2 v_uv;
  void main() {
    vec2 centered = (a_pos - vec2(0.5, 0.5)) * vec2(u_charAspect.x, -1.0);
    vec2 world = centered * u_camZoom + u_camOffset;
    float screenAspect = u_resolution.x / max(u_resolution.y, 1.0);
    vec2 ndc = vec2(world.x / screenAspect, world.y) * 2.0;
    gl_Position = vec4(ndc, 0.0, 1.0);
    v_uv = a_uv;
  }`;

  const FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  uniform sampler2D u_tex;
  uniform float u_opacity;
  uniform vec4 u_clipUV;
  out vec4 outColor;
  void main() {
    if (v_uv.x < u_clipUV.x || v_uv.x > u_clipUV.z || v_uv.y < u_clipUV.y || v_uv.y > u_clipUV.w) {
      discard;
    }
    vec4 tex = texture(u_tex, v_uv);
    float a = tex.a * u_opacity;
    if (a < 0.004) discard;
    outColor = vec4(tex.rgb, a);
  }`;

  const WIRE_FRAG_SRC = `#version 300 es
  precision highp float;
  uniform vec4 u_wireColor;
  out vec4 outColor;
  void main() {
    outColor = u_wireColor;
  }`;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  function buildMesh(gl, cols, rows, bbox) {
    const [u0, v0, u1, v1] = bbox || [0, 0, 1, 1];
    const vertCount = (cols + 1) * (rows + 1);
    const baseUV = new Float32Array(vertCount * 2);
    const deformedPos = new Float32Array(vertCount * 2);

    let ptr = 0;
    for (let r = 0; r <= rows; r++) {
      const v = lerp(v0, v1, r / rows);
      for (let c = 0; c <= cols; c++) {
        const u = lerp(u0, u1, c / cols);
        baseUV[ptr] = u;
        baseUV[ptr + 1] = v;
        deformedPos[ptr] = u;
        deformedPos[ptr + 1] = v;
        ptr += 2;
      }
    }

    const triIndices = new Uint32Array(cols * rows * 6);
    const wireIndices = new Uint32Array(cols * rows * 6);
    let ti = 0;
    let wi = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i0 = r * (cols + 1) + c;
        const i1 = i0 + 1;
        const i2 = i0 + (cols + 1);
        const i3 = i2 + 1;
        triIndices[ti++] = i0; triIndices[ti++] = i2; triIndices[ti++] = i1;
        triIndices[ti++] = i1; triIndices[ti++] = i2; triIndices[ti++] = i3;

        wireIndices[wi++] = i0; wireIndices[wi++] = i1;
        wireIndices[wi++] = i0; wireIndices[wi++] = i2;
        wireIndices[wi++] = i1; wireIndices[wi++] = i2;
      }
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, deformedPos, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, baseUV, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    const triEbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triEbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triIndices, gl.STATIC_DRAW);

    const wireEbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireEbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wireIndices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);

    return {
      cols, rows, vertCount,
      baseUV, deformedPos,
      vao, posBuf, triEbo, wireEbo,
      triCount: triIndices.length,
      wireCount: wireIndices.length,
    };
  }

  function createTextureFromImage(gl, img) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  // 构建轻量 Alpha 命中图（用于精准区分空白区域拖拽 vs 人物不同部位拖拽）
  function buildAlphaMap(img, aspect) {
    const w = 160;
    const h = Math.round(w / aspect);
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      alpha[i] = data[i * 4 + 3];
    }
    return { w, h, alpha };
  }

  function sampleAlphaMap(map, u, v, radius = 1) {
    if (!map || u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const cx = Math.floor(u * (map.w - 1));
    const cy = Math.floor(v * (map.h - 1));
    let maxA = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= map.h) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= map.w) continue;
        const a = map.alpha[y * map.w + x];
        if (a > maxA) maxA = a;
      }
    }
    return maxA;
  }

  function createBlushCanvas(charCfg) {
    const w = 512;
    const h = Math.round(512 / charCfg.aspect);
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    const cheeks = [charCfg.landmarks.cheekL, charCfg.landmarks.cheekR];
    for (const ck of cheeks) {
      const cx = ck.x * w;
      const cy = ck.y * h;
      const rx = ck.rx * w;
      const ry = ck.ry * h;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
      grad.addColorStop(0.0, 'rgba(255, 118, 152, 0.78)');
      grad.addColorStop(0.55, 'rgba(255, 138, 168, 0.36)');
      grad.addColorStop(1.0, 'rgba(255, 138, 168, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 102, 142, 0.42)';
      ctx.lineWidth = 1.4;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * rx * 0.22 - rx * 0.08, ry * 0.12);
        ctx.lineTo(i * rx * 0.22 + rx * 0.12, -ry * 0.16);
        ctx.stroke();
      }
      ctx.restore();
    }
    return cv;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load ' + src));
      img.src = src;
    });
  }

  // =========================================================
  // 3. 预设表情与互动部位标签
  // =========================================================
  const EXPRESSIONS = {
    normal:    { eyeL: 1.00, eyeR: 1.00, brow:  0.00, mouth: 0.00, blush: 0.15, faceX:  0, faceY:  0, faceZ:  0 },
    tsun:      { eyeL: 0.72, eyeR: 0.72, brow: -0.85, mouth: 0.00, blush: 0.52, faceX: -9, faceY: -4, faceZ:  5 },
    shy:       { eyeL: 0.86, eyeR: 0.86, brow:  0.42, mouth: 0.12, blush: 0.92, faceX:  6, faceY: -7, faceZ: -7 },
    wink:      { eyeL: 1.00, eyeR: 0.04, brow:  0.22, mouth: 0.45, blush: 0.35, faceX:  7, faceY:  3, faceZ: -8 },
    surprised: { eyeL: 1.00, eyeR: 1.00, brow:  0.95, mouth: 0.82, blush: 0.24, faceX:  0, faceY:  8, faceZ:  2 },
    sleepy:    { eyeL: 0.00, eyeR: 0.00, brow:  0.18, mouth: 0.05, blush: 0.25, faceX: -2, faceY: -10, faceZ: 8 },
  };

  const PART_LABELS = {
    head:      '摸头 / 前发互动',
    chest:     '胸口弹性互动',
    sleeve_L:  '左广袖拉扯互动',
    sleeve_R:  '右广袖拉扯互动',
    skirt:     '长裙摆拉扯互动',
    hair_back: '后发长发拉扯互动',
    wings:     '龙翼互动',
    tail:      '龙尾互动',
    torso:     '躯干 / 礼服互动',
  };

  // =========================================================
  // 4. 主引擎类
  // =========================================================
  class Live2DViewer {
    constructor() {
      this.canvas = document.getElementById('gl-canvas');
      this.badgeEl = document.getElementById('interact-badge');
      this.gl = this.canvas.getContext('webgl2', {
        alpha: true,
        antialias: true,
        premultipliedAlpha: false,
      });
      if (!this.gl) {
        alert('当前浏览器不支持 WebGL2');
        return;
      }

      this.texProg = createProgram(this.gl, VERT_SRC, FRAG_SRC);
      this.wireProg = createProgram(this.gl, VERT_SRC, WIRE_FRAG_SRC);

      this.toggles = {
        dragFollow: true,
        autoBlink: true,
        breathing: true,
        physics: true,
        showMesh: false,
      };
      this.bgMode = 0;
      this.cameraMode = 'bust';

      // 相机与角色整体位移（左键拖空白区域移动 charPos，右键拖平移 cam）
      this.cam = { x: -0.02, y: -0.44, zoom: 1.72 };
      this.camTarget = { x: -0.02, y: -0.44, zoom: 1.72 };
      this.charPos = { x: 0, y: 0 };
      this.charPosTarget = { x: 0, y: 0 };

      // 独立衣服脱离 / 拖回恢复穿戴状态
      this.clothState = {
        detached: false,
        offsetX: 0,
        offsetY: 0,
        targetX: 0,
        targetY: 0,
        attachBlend: 1.0, // 1 = 穿在身上跟随身体骨架, 0 = 已脱离身体自由移动
        dragStartOffX: 0,
        dragStartOffY: 0,
      };

      this.params = {
        faceX: 0, faceY: 0, faceZ: 0,
        eyeL: 1, eyeR: 1,
        gazeX: 0, gazeY: 0,
        brow: 0, mouth: 0, blush: 0.15,
        bodyX: 0, bodyZ: 0,
        breath: 0.45,
        physMaster: 1.0,
        physHair: 1.0,
        physCloth: 1.0,
        physChest: 1.0,
        wind: 0.22,
      };
      this.exprTarget = { ...EXPRESSIONS.normal };
      this.activeExpr = 'normal';
      this.manualOverride = new Set();

      // 鼠标交互状态
      this.pointer = {
        leftDown: false,
        rightDown: false,
        moved: false,
        dragMode: null, // 'move_char' | 'interact_part'
        hitPart: null,
        grabU: 0.5,
        grabV: 0.5,
        pullTargetX: 0,
        pullTargetY: 0,
        downX: 0, downY: 0,
        lastX: 0, lastY: 0,
        nx: 0, ny: 0,
        active: false,
      };

      // 部位互动附加情绪反馈（会自动衰减回 0）
      this.react = {
        blushBoost: 0,
        squint: 0,
        surprise: 0,
        faceX: 0,
        faceY: 0,
        faceZ: 0,
        bodyZ: 0,
        activePart: null,
        grabU: 0.5,
        grabV: 0.5,
      };
      this.badgeTimer = 0;

      this.motion = { name: null, t: 0, duration: 0 };
      this.blink = { timer: 2.2, phase: 0, active: false, value: 1.0 };

      this.springs = {
        hairFrontX: new Spring1D(165, 11.5, 2.5),
        hairFrontY: new Spring1D(180, 12.0, 2.5),
        hairAhoge:  new Spring1D(130, 8.2, 3.0),
        hairBackLX: new Spring1D(78, 7.2, 3.0),
        hairBackRX: new Spring1D(74, 7.0, 3.0),
        hairBackY:  new Spring1D(92, 8.5, 2.5),
        chestY:     new Spring1D(195, 8.5, 2.8),
        chestX:     new Spring1D(145, 8.2, 2.8),
        chestRPhase:new Spring1D(175, 8.0, 2.8),
        sleeveLX:   new Spring1D(72, 6.8, 3.0),
        sleeveRX:   new Spring1D(66, 6.4, 3.0),
        skirtX:     new Spring1D(58, 6.5, 3.0),
        wingFlap:   new Spring1D(85, 8.0, 2.5),
        tailSway:   new Spring1D(46, 5.8, 3.0),
        bounceY:    new Spring1D(210, 11.0, 2.5),
        // 局部拉扯弹性弹簧（松手后真实回弹！）
        pullX:      new Spring1D(150, 9.2, 0.25),
        pullY:      new Spring1D(150, 9.2, 0.25),
      };

      this.prevState = {
        faceX: 0, faceY: 0, faceZ: 0,
        bodyX: 0, bodyZ: 0, bounceY: 0, breathVal: 0,
        charX: 0, charY: 0,
      };
      this.time = 0;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      this.lastFrameTime = performance.now();

      this.currentChar = null;
      this.layers = [];
      this.voice = null;
      this.voiceEnvelope = null;
      this.conversation = null;
      this.conversationGesture = null;

      this.initUI();
      this.bindEvents();
      this.resize();
      window.addEventListener('resize', () => this.resize());

      this.buildCharacterSwitcher();
      if (window.CHARACTERS && window.CHARACTERS.length > 0) {
        this.loadCharacter(window.CHARACTERS[0].id);
      }

      requestAnimationFrame((t) => this.loop(t));
    }

    showBadge(text, holdSec = 0.8) {
      if (!this.badgeEl) return;
      this.badgeEl.textContent = text;
      this.badgeEl.classList.add('show');
      this.badgeTimer = holdSec;
    }

    buildCharacterSwitcher() {
      const box = document.getElementById('char-switcher');
      box.innerHTML = '';
      (window.CHARACTERS || []).forEach((ch, idx) => {
        const btn = document.createElement('button');
        btn.className = 'pill-btn' + (idx === 0 ? ' active' : '');
        btn.textContent = ch.name;
        btn.dataset.charId = ch.id;
        btn.addEventListener('click', () => {
          box.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.loadCharacter(ch.id);
        });
        box.appendChild(btn);
      });
    }

    async loadCharacter(charId) {
      window.dispatchEvent(new Event('avatar-manual-control'));
      const overlay = document.getElementById('loading-overlay');
      const loadText = document.getElementById('loading-text');
      overlay.classList.remove('hidden');

      const cfg = window.CHARACTERS.find((c) => c.id === charId);
      if (!cfg) return;
      this.currentChar = cfg;
      if (this.voice) this.voice.pause();
      this.voice=null;this.voiceEnvelope=null;
      if (cfg.voice) {
        this.voice=new Audio(cfg.voice.src);
        this.voiceEnvelope=await fetch(cfg.voice.envelope).then(r=>{if(!r.ok)throw new Error('语音分析文件载入失败');return r.json();});
      }
      document.querySelector('[data-motion="talk"]').textContent=cfg.voice?'语音示范':'口型演示';

      for (const l of this.layers) {
        if (l.texture) this.gl.deleteTexture(l.texture);
      }
      this.layers = [];

      loadText.textContent = `正在加载 ${cfg.name} 分层贴图与网格...`;
      const loaded = [];
      for (const layerCfg of cfg.layers) {
        let imgSource;
        let alphaMap = null;
        if (layerCfg.procedural === 'blush') {
          imgSource = createBlushCanvas(cfg);
        } else {
          imgSource = await loadImage(layerCfg.src);
          alphaMap = buildAlphaMap(imgSource, cfg.aspect);
        }
        const tex = createTextureFromImage(this.gl, imgSource);
        const mesh = buildMesh(this.gl, layerCfg.cols, layerCfg.rows, layerCfg.bbox);
        loaded.push({
          ...layerCfg,
          visible: layerCfg.visible !== false,
          texture: tex,
          alphaMap,
          mesh,
          opacity: 1.0,
        });
      }
      this.layers = loaded;
      Object.assign(this.params,{physChest:1,physCloth:1,physHair:1,wind:.22},cfg.defaults || {});
      ['physChest','physCloth','physHair','wind'].forEach(k=>this.syncSliderUI(k,this.params[k]));
      const hint=document.querySelector('.hint-box');
      if (!this.defaultHint) this.defaultHint=hint.innerHTML;
      hint.innerHTML=cfg.interactionHint || this.defaultHint;

      this.charPos.x = 0; this.charPos.y = 0;
      this.charPosTarget.x = 0; this.charPosTarget.y = 0;
      this.resetClothAttach(true);
      this.applyCameraMode(this.cameraMode, true);
      this.buildLayerListUI();

      Object.values(this.springs).forEach((s) => s.reset());
      overlay.classList.add('hidden');
    }

    applyCameraMode(mode, instant = false) {
      this.cameraMode = mode;
      const btn = document.getElementById('btn-camera-mode');
      const presets = this.currentChar ? this.currentChar.camera : {
        bust: { x: -0.02, y: -0.44, zoom: 1.72 },
        full: { x: 0, y: 0.0, zoom: 0.94 },
      };
      const target = mode === 'bust' ? presets.bust : presets.full;
      this.camTarget.x = target.x;
      this.camTarget.y = target.y;
      this.camTarget.zoom = target.zoom;
      this.charPosTarget.x = 0;
      this.charPosTarget.y = 0;
      if (instant) {
        this.cam.x = target.x;
        this.cam.y = target.y;
        this.cam.zoom = target.zoom;
        this.charPos.x = 0;
        this.charPos.y = 0;
      }
      btn.textContent = mode === 'bust' ? '视角：半身' : '视角：全身';
    }

    resetClothAttach(instant = false) {
      this.clothState.detached = false;
      this.clothState.targetX = 0;
      this.clothState.targetY = 0;
      if (instant) {
        this.clothState.offsetX = 0;
        this.clothState.offsetY = 0;
        this.clothState.attachBlend = 1.0;
      }
    }

    buildLayerListUI() {
      const list = document.getElementById('layer-list');
      list.innerHTML = '';
      [...this.layers].reverse().forEach((layer) => {
        if (layer.hiddenInUI) return;
        const row = document.createElement('label');
        row.className = 'layer-item';

        const left = document.createElement('div');
        left.className = 'layer-left';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = layer.visible;
        cb.addEventListener('change', () => {
          layer.visible = cb.checked;
          // 同步联动附属图层（例如衣服内衬跟随衣服主层开关）
          this.layers.forEach((other) => {
            if (other.linkedTo === layer.id) other.visible = cb.checked;
          });
        });
        const nameSpan = document.createElement('span');
        nameSpan.textContent = layer.name;
        left.appendChild(cb);
        left.appendChild(nameSpan);

        const tag = document.createElement('span');
        tag.className = 'layer-mesh-tag';
        tag.textContent = `${layer.cols}×${layer.rows}`;

        row.appendChild(left);
        row.appendChild(tag);
        list.appendChild(row);
      });
    }

    initUI() {
      document.querySelectorAll('.slider-row').forEach(row=>{
        const input=row.querySelector('input'),label=row.querySelector('label');
        if(input&&label)label.htmlFor=input.id;
      });
      document.getElementById('btn-parameters').addEventListener('click',e=>{
        const open=document.body.classList.toggle('parameters-open');e.currentTarget.setAttribute('aria-expanded',String(open));
      });
      document.querySelectorAll('[data-toggle]').forEach((btn) => {
        const key = btn.dataset.toggle;
        btn.addEventListener('click', () => {
          this.toggles[key] = !this.toggles[key];
          btn.classList.toggle('active', this.toggles[key]);
        });
      });

      const bgNames = ['背景：暗色', '背景：浅色', '背景：绿幕'];
      const bgClasses = ['', 'bg-light', 'bg-chroma'];
      const appEl = document.getElementById('app');
      document.getElementById('btn-bg').addEventListener('click', (e) => {
        this.bgMode = (this.bgMode + 1) % 3;
        appEl.classList.remove('bg-light', 'bg-chroma');
        if (bgClasses[this.bgMode]) appEl.classList.add(bgClasses[this.bgMode]);
        e.currentTarget.textContent = bgNames[this.bgMode];
      });

      document.getElementById('btn-camera-mode').addEventListener('click', () => {
        this.applyCameraMode(this.cameraMode === 'bust' ? 'full' : 'bust');
      });

      document.getElementById('btn-reset-view').addEventListener('click', () => {
        this.resetClothAttach(false);
        this.applyCameraMode(this.cameraMode);
      });

      document.querySelectorAll('#expression-list .preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#expression-list .preset-btn').forEach((b) => b.classList.remove('active'));
          window.dispatchEvent(new Event('avatar-manual-control'));
          btn.classList.add('active');
          const key = btn.dataset.expr;
          this.activeExpr = key;
          this.exprTarget = { ...EXPRESSIONS[key] };
          this.manualOverride.clear();
        });
      });

      document.querySelectorAll('#motion-list .preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.triggerMotion(btn.dataset.motion, btn);
        });
      });

      Object.keys(this.params).forEach((key) => {
        const el = document.getElementById('param-' + key);
        if (!el) return;
        el.addEventListener('input', () => {
          window.dispatchEvent(new Event('avatar-manual-control'));
          this.params[key] = parseFloat(el.value);
          this.manualOverride.add(key);
          this.updateSliderLabel(key, this.params[key]);
        });
      });

      document.getElementById('btn-reset-params').addEventListener('click', () => {
        this.resetClothAttach(false);
        this.manualOverride.clear();
        this.activeExpr = 'normal';
        this.exprTarget = { ...EXPRESSIONS.normal };
        document.querySelectorAll('#expression-list .preset-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.expr === 'normal');
        });
        Object.assign(this.params, {
          faceX: 0, faceY: 0, faceZ: 0,
          eyeL: 1, eyeR: 1, gazeX: 0, gazeY: 0,
          brow: 0, mouth: 0, blush: 0.15,
          bodyX: 0, bodyZ: 0, breath: 0.45,
          physMaster: 1.0, physHair: 1.0, physCloth: 1.0, physChest: 1.0, wind: 0.22,
        });
        Object.assign(this.params,this.currentChar?.defaults || {});
        this.motion.name=null;
        if(this.voice){this.voice.pause();this.voice.currentTime=0;}
        document.querySelectorAll('#motion-list .preset-btn').forEach(b=>b.classList.remove('active'));
        Object.keys(this.params).forEach((k) => this.syncSliderUI(k, this.params[k]));
      });
    }

    triggerMotion(name, btnEl = null) {
      window.dispatchEvent(new Event('avatar-manual-control'));
      for (const key of ['faceX','faceY','faceZ','bodyX','bodyZ']) this.manualOverride.delete(key);
      if (this.voice) {this.voice.pause();this.voice.currentTime=0;}
      if (name==='stop') {
        this.motion.name=null;
        if(this.voice){this.voice.pause();this.voice.currentTime=0;}
        this.activeExpr='normal';this.exprTarget={...EXPRESSIONS.normal};
        this.manualOverride.delete('mouth');this.params.mouth=0;
        document.querySelectorAll('#expression-list .preset-btn').forEach(b=>b.classList.toggle('active',b.dataset.expr==='normal'));
        document.querySelectorAll('#motion-list .preset-btn').forEach(b=>b.classList.remove('active'));
        this.showBadge('动作已停止，回到待机',1.2);return;
      }
      const durations = { nod: 1.4, tilt: 2.0, talk: 3.4, breeze: 3.8, bounce: 1.1 };
      Object.assign(durations,this.currentChar?.motionDurations || {});
      if (name==='talk' && this.voice) {
        this.voice.currentTime=0;this.voice.play().catch(error=>this.showBadge('语音播放失败：'+error.message,3));
        durations.talk=this.voiceEnvelope.duration;
      }
      this.motion = { name, t: 0, duration: durations[name] || 1.6 };
      if (name === 'bounce') {
        this.springs.bounceY.v -= 7.2;
        this.springs.chestY.v += 10.5;
        this.springs.chestRPhase.v += 9.2;
        this.springs.chestX.v += (Math.random() - 0.5) * 4.5;
        this.springs.hairFrontY.v += 6.5;
        this.springs.hairBackY.v += 7.0;
        this.springs.hairAhoge.v += 11.0;
        this.springs.sleeveLX.v -= 4.2;
        this.springs.sleeveRX.v += 4.6;
        this.springs.skirtX.v += (Math.random() - 0.5) * 5.0;
      }
      document.querySelectorAll('#motion-list .preset-btn').forEach((b) => {
        b.classList.toggle('active', b === btnEl || b.dataset.motion === name);
      });
    }

    setConversation(value) {
      this.conversationGesture=null;
      this.motion.name=null;
      if(this.voice){this.voice.pause();this.voice.currentTime=0;}
      this.manualOverride.clear();
      this.conversation=value?{state:value.state,emotion:value.emotion,mouth:0}:null;
      this.activeExpr=value?'conversation':'normal';
      this.exprTarget={...EXPRESSIONS.normal};
      if(value?.pose)for(const key of Object.keys(this.exprTarget)) {
        const n=value.pose[key];if(Number.isFinite(n))this.exprTarget[key]=clamp(n,key.startsWith('face')?-8:key==='brow'?-1:0,key.startsWith('face')?8:1);
      }
      document.querySelectorAll('#expression-list .preset-btn,#motion-list .preset-btn').forEach(b=>b.classList.remove('active'));
    }

    setConversationMouth(value) {if(this.conversation)this.conversation.mouth=clamp(value,0,1);}

    playConversationGesture(name,intensity=.5) {
      if(['nod','tilt'].includes(name))this.conversationGesture={name,t:0,duration:1.4,intensity:clamp(intensity,.15,.85)};
    }

    // 屏幕坐标 -> 角色归一化坐标 (u, v) ∈ [0,1]x[0,1]
    screenToCharUV(clientX, clientY) {
      if (!this.currentChar) return { u: -1, v: -1 };
      const rect = this.canvas.getBoundingClientRect();
      const ndcX = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2.0 - 1.0;
      const ndcY = 1.0 - ((clientY - rect.top) / Math.max(rect.height, 1)) * 2.0;
      const screenAspect = rect.width / Math.max(rect.height, 1);
      const worldX = ndcX * 0.5 * screenAspect;
      const worldY = ndcY * 0.5;
      const offX = this.cam.x + this.charPos.x;
      const offY = this.cam.y + this.charPos.y;
      const u = (worldX - offX) / (this.cam.zoom * this.currentChar.aspect) + 0.5;
      const v = 0.5 - (worldY - offY) / this.cam.zoom;
      return { u, v };
    }

    // 精准判定鼠标命中的是空白背景、已脱离的衣服，还是人物的具体部位
    detectHitPart(u, v) {
      if (!this.currentChar) return null;
      const lm = this.currentChar.landmarks;

      // 0. 若衣服当前已与身体分离，优先检测鼠标是否点中了漂浮在外的衣服层（带位移偏移！）
      if (this.clothState.detached) {
        const cu = u - this.clothState.offsetX;
        const cv = v - this.clothState.offsetY;
        if (cu >= 0 && cu <= 1 && cv >= 0 && cv <= 1) {
          const frontCloth = this.layers.find((l) => l.id === 'clothes_front' && l.visible && l.alphaMap);
          const backCloth = this.layers.find((l) => l.id === 'clothes_back' && l.visible && l.alphaMap);
          if ((frontCloth && sampleAlphaMap(frontCloth.alphaMap, cu, cv, 3) > 22) ||
              (backCloth && sampleAlphaMap(backCloth.alphaMap, cu, cv, 3) > 22)) {
            return 'detached_cloth';
          }
        }
      }

      if (u < 0 || u > 1 || v < 0 || v > 1) return null;
      const hitLayers = new Set();
      for (const l of this.layers) {
        if (!l.visible || !l.alphaMap) continue;
        // 已脱离时跳过衣服层在原位的碰撞，让底下的身体部位可直接被点到！
        if (this.clothState.detached && l.deformType === 'clothes_drape') continue;
        if (sampleAlphaMap(l.alphaMap, u, v, 2) > 26) {
          hitLayers.add(l.id);
          hitLayers.add(l.deformType);
        }
      }
      if (hitLayers.size === 0) return null;

      // 1. 头部优先
      if (hitLayers.has('front_hair') || hitLayers.has('head_base') ||
          hitLayers.has('eye_open_L') || hitLayers.has('eye_open_R')) {
        return 'head';
      }

      // 2. 胸口热区优先（含外衣覆盖胸口的角色如女仆装，让轻拖/点胸口始终能触发胸口物理互动！）
      if (!this.currentChar.rigidArmor && (hitLayers.has('body_base') || hitLayers.has('body_clothes') ||
          (this.currentChar.chestOnClothes && !this.clothState.detached && hitLayers.has('clothes_front')))) {
        const dL = Math.hypot((u - lm.chestL.x) / (lm.chestL.rx * 1.15), (v - lm.chestL.y) / (lm.chestL.ry * 1.15));
        const dR = Math.hypot((u - lm.chestR.x) / (lm.chestR.rx * 1.15), (v - lm.chestR.y) / (lm.chestR.ry * 1.15));
        if (dL < 1.0 || dR < 1.0) return 'chest';
      }

      // 3. 独立飘逸衣服层（未脱离时命中衣服袖子/裙摆则只拉扯衣服，拉超阈值可整件脱离！）
      if (!this.clothState.detached && hitLayers.has('clothes_front')) {
        const slL = lm.sleeveL;
        if (u >= slL.x0 && u <= slL.x1 && v >= slL.y0 && v <= slL.y1) return 'sleeve_L';
        const slR = lm.sleeveR;
        if (u >= slR.x0 && u <= slR.x1 && v >= slR.y0 && v <= slR.y1) return 'sleeve_R';
        if (v >= lm.skirt.waistY - 0.02) return 'skirt';
        return u < 0.45 ? 'sleeve_L' : 'sleeve_R';
      }

      // 4. 纯身体层（躯干 / 裸露手臂与双腿）
      if (hitLayers.has('body_base') || hitLayers.has('body_clothes')) {
        return 'torso';
      }

      if (hitLayers.has('back_hair')) return 'hair_back';
      if (hitLayers.has('wings_tail')) {
        return v < 0.54 ? 'wings' : 'tail';
      }
      return 'torso';
    }

    triggerPartTap(part, u, v) {
      this.react.activePart = part;
      this.react.grabU = u;
      this.react.grabV = v;
      if (part === 'chest') {
        this.springs.chestY.v += 13.5;
        this.springs.chestRPhase.v += 11.8;
        this.springs.chestX.v += (u < this.currentChar.landmarks.chestCenter.x ? 5.5 : -5.5);
        this.react.blushBoost = Math.min(this.react.blushBoost + 0.65, 0.9);
        this.react.surprise = 0.7;
        this.react.bodyZ += (u < 0.46 ? 5.0 : -5.0);
        this.showBadge('轻点胸口 · 害羞弹跳反馈', 1.2);
      } else if (part === 'head') {
        this.springs.hairAhoge.v += 14.0;
        this.springs.hairFrontY.v += 7.5;
        this.react.blushBoost = Math.min(this.react.blushBoost + 0.4, 0.8);
        this.react.squint = 0.85;
        this.triggerMotion('nod');
        this.showBadge('摸头互动 · 开心点头', 1.2);
      } else if (part === 'sleeve_L') {
        this.springs.sleeveLX.v -= 8.5;
        this.springs.pullX.v -= 0.42;
        this.showBadge('轻拂左袖 · 织物飘动', 1.1);
      } else if (part === 'sleeve_R') {
        this.springs.sleeveRX.v += 8.5;
        this.springs.pullX.v += 0.42;
        this.showBadge('轻拂右袖 · 织物飘动', 1.1);
      } else if (part === 'skirt') {
        this.springs.skirtX.v += (u < 0.5 ? -7.5 : 7.5);
        this.springs.pullY.v -= 0.35;
        this.react.blushBoost = Math.min(this.react.blushBoost + 0.35, 0.7);
        this.showBadge('轻提裙摆 · 裙幅涟漪', 1.1);
      } else if (part === 'hair_back') {
        this.springs.hairBackLX.v -= 7.5;
        this.springs.hairBackRX.v += 7.5;
        this.showBadge('轻拨长发 · 秀发摇曳', 1.1);
      } else if (part === 'wings' || part === 'tail') {
        this.springs.wingFlap.v += 10.0;
        this.springs.tailSway.v += 8.5;
        this.react.surprise = 0.55;
        this.showBadge(part === 'wings' ? '轻触龙翼 · 展翼反应' : '轻触龙尾 · 摇尾反应', 1.1);
      } else {
        this.triggerMotion('bounce');
      }
    }

    updateSliderLabel(key, val) {
      const span = document.getElementById('val-' + key);
      if (!span) return;
      const isDeg = key.startsWith('face') || key.startsWith('body');
      span.textContent = isDeg ? val.toFixed(1) : val.toFixed(2);
    }

    syncSliderUI(key, val) {
      const el = document.getElementById('param-' + key);
      if (el && document.activeElement !== el) {
        el.value = val;
      }
      this.updateSliderLabel(key, val);
    }

    bindEvents() {
      const cv = this.canvas;
      cv.addEventListener('contextmenu', (e) => e.preventDefault());

      cv.addEventListener('pointerdown', (e) => {
        cv.setPointerCapture(e.pointerId);
        this.pointer.downX = e.clientX;
        this.pointer.downY = e.clientY;
        this.pointer.lastX = e.clientX;
        this.pointer.lastY = e.clientY;
        this.pointer.moved = false;
        this.updatePointerNorm(e);

        if (e.button === 0) {
          this.pointer.leftDown = true;
          const { u, v } = this.screenToCharUV(e.clientX, e.clientY);
          const part = this.detectHitPart(u, v);
          if (part === 'detached_cloth') {
            this.pointer.dragMode = 'drag_detached_cloth';
            this.pointer.hitPart = 'detached_cloth';
            this.pointer.grabU = u;
            this.pointer.grabV = v;
            this.clothState.dragStartOffX = this.clothState.targetX;
            this.clothState.dragStartOffY = this.clothState.targetY;
            this.showBadge('移动已分离的衣服 · 拖回身体可恢复穿戴', 2.0);
          } else if (part) {
            this.pointer.dragMode = 'interact_part';
            this.pointer.hitPart = part;
            this.pointer.grabU = u;
            this.pointer.grabV = v;
            this.pointer.pullTargetX = 0;
            this.pointer.pullTargetY = 0;
            this.react.activePart = part;
            this.react.grabU = u;
            this.react.grabV = v;
            this.showBadge(`互动中：${PART_LABELS[part] || part}`, 2.0);
          } else {
            this.pointer.dragMode = 'move_char';
            this.pointer.hitPart = null;
            this.showBadge('拖拽空白处 · 移动整个人物', 2.0);
          }
        }
        if (e.button === 2) {
          this.pointer.rightDown = true;
        }
      });

      cv.addEventListener('pointermove', (e) => {
        const dx = e.clientX - this.pointer.lastX;
        const dy = e.clientY - this.pointer.lastY;
        this.pointer.lastX = e.clientX;
        this.pointer.lastY = e.clientY;
        if (Math.hypot(e.clientX - this.pointer.downX, e.clientY - this.pointer.downY) > 5) {
          this.pointer.moved = true;
        }
        this.updatePointerNorm(e);

        // 动态切换鼠标手势（悬停角色部位 vs 空白区）
        if (!this.pointer.leftDown && !this.pointer.rightDown) {
          const { u, v } = this.screenToCharUV(e.clientX, e.clientY);
          const hoverPart = this.detectHitPart(u, v);
          cv.style.cursor = hoverPart ? 'pointer' : 'grab';
        }

        if (this.pointer.rightDown) {
          const scale = 1.0 / Math.max(this.canvas.clientHeight, 1);
          this.camTarget.x += dx * scale * 1.0;
          this.camTarget.y -= dy * scale * 1.0;
        } else if (this.pointer.leftDown) {
          if (this.pointer.dragMode === 'move_char') {
            // ★ 左键拖拽空白区域：让整个人物丝滑跟随移动（屏幕像素 -> 世界坐标 1:1 跟手） ★
            const scale = 1.0 / Math.max(this.canvas.clientHeight, 1);
            this.charPosTarget.x = clamp(this.charPosTarget.x + dx * scale * 1.0, -1.2, 1.2);
            this.charPosTarget.y = clamp(this.charPosTarget.y - dy * scale * 1.0, -1.2, 1.2);
            this.showBadge('拖拽空白处 · 整个人物跟随移动', 0.9);
          } else if (this.pointer.dragMode === 'drag_detached_cloth') {
            // ★ 拖拽已经脱离身体的独立衣服：自由移动，拖回身体区域自动吸附恢复穿戴！ ★
            const cur = this.screenToCharUV(e.clientX, e.clientY);
            const nextX = clamp(this.clothState.dragStartOffX + (cur.u - this.pointer.grabU), -1.8, 1.8);
            const nextY = clamp(this.clothState.dragStartOffY + (cur.v - this.pointer.grabV), -1.4, 1.4);
            this.clothState.targetX = nextX;
            this.clothState.targetY = nextY;
            const homeDist = Math.hypot(nextX * (this.currentChar ? this.currentChar.aspect : 0.56), nextY);
            if (homeDist < 0.085) {
              // 已经拽回身体正上方：立刻磁性吸附恢复穿戴！
              this.resetClothAttach(false);
              this.pointer.dragMode = null;
              this.pointer.leftDown = false;
              this.springs.skirtX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 12.0;
              this.springs.sleeveRX.v += 5.0;
              this.springs.sleeveLX.v -= 5.0;
              this.showBadge('已恢复穿戴！', 1.4);
            } else if (homeDist < 0.17) {
              this.showBadge('靠近身体 · 松手即可恢复穿戴', 0.9);
            } else {
              this.showBadge('移动已分离的衣服 · 拖回身体可恢复穿戴', 0.9);
            }
          } else if (this.pointer.dragMode === 'interact_part') {
            // ★ 左键拖拽人物身上部位：计算该部位相对拉扯向量并触发弹性与神态反馈 ★
            const cur = this.screenToCharUV(e.clientX, e.clientY);
            const rawDX = cur.u - this.pointer.grabU;
            const rawDY = cur.v - this.pointer.grabV;
            const part = this.pointer.hitPart;
            this.showBadge(`互动中：${PART_LABELS[part] || part}`, 0.9);

            if (part === 'chest') {
              this.pointer.pullTargetX = softLimit(rawDX * 0.75, 0.036);
              this.pointer.pullTargetY = softLimit(rawDY * 0.75, 0.032);
              this.springs.chestX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 18.0;
              this.springs.chestY.v += (dy / Math.max(this.canvas.clientHeight, 1)) * 22.0;
              this.springs.chestRPhase.v += (dy / Math.max(this.canvas.clientHeight, 1)) * 19.0;
              this.react.blushBoost = clamp(this.react.blushBoost + 0.035, 0, 0.92);
              this.react.surprise = clamp(this.react.surprise + 0.04, 0, 0.75);
              this.react.faceY = clamp(-rawDY * 80 - 6, -16, 12);
              this.react.bodyZ = clamp(-rawDX * 70, -9, 9);
            } else if (part === 'head') {
              this.pointer.pullTargetX = softLimit(rawDX * 0.55, 0.030);
              this.pointer.pullTargetY = softLimit(rawDY * 0.55, 0.025);
              this.react.faceX = clamp(rawDX * 140, -22, 22);
              this.react.faceY = clamp(-rawDY * 130, -18, 18);
              this.react.faceZ = clamp(-rawDX * 95, -18, 18);
              this.springs.hairFrontX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 16.0;
              this.springs.hairAhoge.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 26.0;
              if (Math.abs(dx) > 1.5) {
                this.react.squint = clamp(this.react.squint + 0.055, 0, 0.85);
                this.react.blushBoost = clamp(this.react.blushBoost + 0.025, 0, 0.75);
              }
            } else if (part === 'sleeve_L' || part === 'sleeve_R' || part === 'skirt') {
              // ★ 衣服轻拉弹性回弹；拖拽超过阈值自动与身体分离！ ★
              const aspect = this.currentChar ? this.currentChar.aspect : 0.5625;
              const pullDist = Math.hypot(rawDX * aspect, rawDY);
              const DETACH_THRESHOLD = 0.145; // 拉开约 15% 角色身高距离触发脱离

              if (pullDist >= DETACH_THRESHOLD) {
                this.clothState.detached = true;
                this.clothState.targetX = rawDX;
                this.clothState.targetY = rawDY;
                this.clothState.dragStartOffX = 0;
                this.clothState.dragStartOffY = 0;
                this.pointer.dragMode = 'drag_detached_cloth';
                this.pointer.hitPart = 'detached_cloth';
                this.pointer.pullTargetX = 0;
                this.pointer.pullTargetY = 0;
                this.react.blushBoost = clamp(this.react.blushBoost + 0.55, 0, 0.92);
                this.react.surprise = 0.65;
                this.showBadge('衣服已与身体分离 · 拖回身体可恢复穿戴', 2.0);
              } else {
                const maxX = part === 'skirt' ? 0.145 : 0.135;
                this.pointer.pullTargetX = softLimit(rawDX * 1.05, maxX);
                this.pointer.pullTargetY = softLimit(rawDY * 0.95, 0.105);
                if (part === 'sleeve_L') this.springs.sleeveLX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 22.0;
                if (part === 'sleeve_R') this.springs.sleeveRX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 22.0;
                if (part === 'skirt') this.springs.skirtX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 20.0;
                const pct = Math.min(99, Math.round((pullDist / DETACH_THRESHOLD) * 100));
                this.showBadge(`${PART_LABELS[part]} · 继续拉动脱离 (${pct}%)`, 0.9);
              }
            } else if (part === 'hair_back') {
              this.pointer.pullTargetX = softLimit(rawDX * 0.95, 0.100);
              this.pointer.pullTargetY = softLimit(rawDY * 0.80, 0.070);
              const hSpring = this.pointer.grabU < 0.5 ? this.springs.hairBackLX : this.springs.hairBackRX;
              hSpring.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 20.0;
              this.react.faceZ = clamp(rawDX * 50, -12, 12);
            } else if (part === 'wings' || part === 'tail') {
              this.pointer.pullTargetX = softLimit(rawDX * 0.90, 0.095);
              this.pointer.pullTargetY = softLimit(rawDY * 0.85, 0.075);
              this.springs.wingFlap.v += (dy / Math.max(this.canvas.clientHeight, 1)) * -16.0;
              this.springs.tailSway.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 18.0;
              this.react.surprise = clamp(this.react.surprise + 0.025, 0, 0.6);
              this.react.faceX = clamp((part === 'wings' ? rawDX : -rawDX) * 50, -14, 14);
            } else {
              // ★ 拖拽躯干：通过整体骨架重心与扭转连动（脖子与头部 100% 严丝合缝跟随，绝不分离！） ★
              this.pointer.pullTargetX = 0;
              this.pointer.pullTargetY = 0;
              this.react.bodyZ = clamp(rawDX * 52, -12, 12);
              this.react.faceX = clamp(rawDX * 40, -14, 14);
              this.react.faceY = clamp(-rawDY * 40, -12, 12);
              this.springs.bounceY.v += (dy / Math.max(this.canvas.clientHeight, 1)) * 8.0;
            }
          }
        }
      });

      cv.addEventListener('pointerup', (e) => {
        if (e.button === 0 && this.pointer.leftDown) {
          if (this.pointer.dragMode === 'drag_detached_cloth') {
            const aspect = this.currentChar ? this.currentChar.aspect : 0.5625;
            const homeDist = Math.hypot(this.clothState.targetX * aspect, this.clothState.targetY);
            if (homeDist < 0.17) {
              this.resetClothAttach(false);
              this.springs.skirtX.v += 5.0;
              this.showBadge('已恢复穿戴！', 1.4);
            }
          } else if (!this.pointer.moved) {
            const { u, v } = this.screenToCharUV(e.clientX, e.clientY);
            const part = this.detectHitPart(u, v);
            if (part && part !== 'detached_cloth') {
              this.triggerPartTap(part, u, v);
            } else if (!part) {
              this.triggerMotion('bounce');
            }
          } else if (this.pointer.dragMode === 'interact_part') {
            this.springs.pullX.v -= this.pointer.pullTargetX * 8.0;
            this.springs.pullY.v -= this.pointer.pullTargetY * 8.0;
            if (this.pointer.hitPart === 'chest') {
              this.springs.chestY.v -= this.pointer.pullTargetY * 220;
              this.springs.chestRPhase.v -= this.pointer.pullTargetY * 190;
            }
          }
        }
        this.pointer.leftDown = false;
        this.pointer.rightDown = false;
        this.pointer.dragMode = null;
        this.pointer.pullTargetX = 0;
        this.pointer.pullTargetY = 0;
      });

      cv.addEventListener('pointerleave', () => {
        this.pointer.active = false;
      });

      cv.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09;
        this.camTarget.zoom = clamp(this.camTarget.zoom * factor, 0.55, 3.6);
      }, { passive: false });
    }

    updatePointerNorm(e) {
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.nx = clamp(((e.clientX - rect.left) / rect.width - 0.5) * 2.0, -1, 1);
      this.pointer.ny = clamp(((e.clientY - rect.top) / rect.height - 0.5) * 2.0, -1, 1);
      this.pointer.active = true;
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.floor(this.canvas.clientWidth * dpr);
      const h = Math.floor(this.canvas.clientHeight * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    // =========================================================
    // 5. 每帧参数、动作、眨眼与弹簧物理求解
    // =========================================================
    updateSimulation(dt) {
      this.time += dt;

      if (this.badgeTimer > 0) {
        this.badgeTimer -= dt;
        if (this.badgeTimer <= 0 && this.badgeEl) {
          this.badgeEl.classList.remove('show');
        }
      }

      // 相机与角色位移平滑跟随
      const camLerp = 1 - Math.exp(-12 * dt);
      this.cam.x = lerp(this.cam.x, this.camTarget.x, camLerp);
      this.cam.y = lerp(this.cam.y, this.camTarget.y, camLerp);
      this.cam.zoom = lerp(this.cam.zoom, this.camTarget.zoom, camLerp);

      const moveLerp = 1 - Math.exp(-16 * dt);
      this.charPos.x = lerp(this.charPos.x, this.charPosTarget.x, moveLerp);
      this.charPos.y = lerp(this.charPos.y, this.charPosTarget.y, moveLerp);

      // 衣服脱离位移平滑插值（自由拖动顺滑跟手，拖回身体磁性吸附丝滑贴合）
      const clothLerp = 1 - Math.exp(-15 * dt);
      this.clothState.offsetX = lerp(this.clothState.offsetX, this.clothState.targetX, clothLerp);
      this.clothState.offsetY = lerp(this.clothState.offsetY, this.clothState.targetY, clothLerp);
      const targetBlend = this.clothState.detached ? 0.0 : 1.0;
      this.clothState.attachBlend = lerp(this.clothState.attachBlend, targetBlend, 1 - Math.exp(-10 * dt));

      // 互动情绪自然衰减
      const decay = Math.exp(-3.2 * dt);
      if (!(this.pointer.leftDown && this.pointer.dragMode === 'interact_part')) {
        this.react.blushBoost *= decay;
        this.react.squint *= decay;
        this.react.surprise *= decay;
        this.react.faceX *= decay;
        this.react.faceY *= decay;
        this.react.faceZ *= decay;
        this.react.bodyZ *= decay;
      }

      // 表情目标平滑插值
      const exprLerp = 1 - Math.exp(-7.5 * dt);
      for (const k of ['eyeL', 'eyeR', 'brow', 'mouth', 'blush']) {
        if (!this.manualOverride.has(k)) {
          this.params[k] = lerp(this.params[k], this.exprTarget[k], exprLerp);
        }
      }

      // 悬停视线/头部跟随（空白拖拽移动角色时不抢角，交互拉扯时优先部位反馈）
      let targetFaceX = (this.exprTarget.faceX || 0) + this.react.faceX;
      let targetFaceY = (this.exprTarget.faceY || 0) + this.react.faceY;
      let targetFaceZ = (this.exprTarget.faceZ || 0) + this.react.faceZ;
      let targetBodyX = 0;
      let targetBodyZ = this.react.bodyZ;
      let targetGazeX = 0;
      let targetGazeY = 0;

      if (this.toggles.dragFollow && this.pointer.active && !this.pointer.leftDown) {
        targetFaceX += this.pointer.nx * 14;
        targetFaceY += -this.pointer.ny * 10;
        targetFaceZ += -this.pointer.nx * 5.5;
        targetBodyX += this.pointer.nx * 4.5;
        targetBodyZ += -this.pointer.nx * 3.5;
        targetGazeX += this.pointer.nx * 0.78;
        targetGazeY += -this.pointer.ny * 0.65;
      }

      // 轻柔待机微动
      const idleGain=this.currentChar?.idleMotionScale ?? 1;
      targetFaceX += (Math.sin(this.time * 0.85) * 1.8 + Math.sin(this.time * 0.43) * 1.1)*idleGain;
      targetFaceZ += Math.sin(this.time * 0.62) * 1.3*idleGain;
      targetBodyX += Math.sin(this.time * 0.55) * 1.1*idleGain;

      // 角色整身拖拽移动时的惯性前倾/滞后（让移动整个人物时头发衣服胸口一起灵动摇摆！）
      const safeDt = Math.min(dt, 1 / 30);
      const moveVX = (this.charPos.x - this.prevState.charX) / Math.max(safeDt, 1e-4);
      const moveVY = (this.charPos.y - this.prevState.charY) / Math.max(safeDt, 1e-4);
      targetBodyZ += clamp(moveVX * 5.5, -10, 10);
      targetFaceZ += clamp(moveVX * 4.0, -8, 8);

      // 动作预设
      let motionMouth = 0;
      let motionWindBoost = 0;
      if (this.motion.name) {
        this.motion.t += dt;
        const p = this.motion.t / this.motion.duration;
        const env = Math.sin(clamp(p, 0, 1) * Math.PI);
        if (this.motion.name === 'nod') {
          if(this.currentChar?.singleNod)targetFaceY-=14*env*env;
          else {targetFaceY -= Math.sin(p * Math.PI * 4) * 13 * env;targetBodyZ += Math.sin(p * Math.PI * 2) * 2.5 * env;}
        } else if (this.motion.name === 'tilt') {
          targetFaceZ += 17 * env;
          targetFaceX += 8 * env;
          targetBodyZ += 5 * env;
          targetGazeX -= 0.35 * env;
        } else if (this.motion.name === 'talk') {
          const syll = Math.abs(Math.sin(this.motion.t * 9.5)) * 0.55
                     + Math.abs(Math.sin(this.motion.t * 15.2 + 0.7)) * 0.45;
          if (!this.voice) motionMouth = clamp(syll * env * 1.15, 0, 1);
          targetFaceY += Math.sin(this.motion.t * 4.5) * 4.5 * env;
          targetFaceZ += Math.sin(this.motion.t * 2.7) * 5.0 * env;
          targetBodyX += Math.sin(this.motion.t * 2.1) * 3.0 * env;
        } else if (this.motion.name === 'breeze') {
          motionWindBoost = 1.05 * env;
          targetFaceZ -= 5 * env;
        } else if (this.motion.name === 'bounce') {
          targetFaceY += Math.sin(p * Math.PI * 2) * 6 * env;
        }

        if (this.motion.t >= this.motion.duration) {
          this.motion.name = null;
          document.querySelectorAll('#motion-list .preset-btn').forEach((b) => b.classList.remove('active'));
        }
      }

      const followLerp = 1 - Math.exp(-8.5 * dt);
      if(this.conversation) {
        const phase=this.conversation.state;
        if(phase==='thinking'){targetGazeX+=Math.sin(this.time*.8)*.18;targetFaceX+=Math.sin(this.time*.7)*1.2;}
        if(phase==='speaking'){targetFaceY+=Math.sin(this.time*1.7)*.8;targetFaceZ+=Math.sin(this.time*1.1)*.65;targetBodyZ+=Math.sin(this.time*.8)*.3;}
        if(phase==='listening'){targetGazeX=0;targetGazeY=0;}
      }
      if(this.conversationGesture) {
        const g=this.conversationGesture;g.t+=dt;const env=Math.sin(Math.min(1,g.t/g.duration)*Math.PI)**2;
        if(g.name==='nod')targetFaceY-=(5+g.intensity*4)*env;
        if(g.name==='tilt'){targetFaceZ+=(3+g.intensity*3)*env;targetFaceX+=1.5*env;}
        if(g.t>=g.duration)this.conversationGesture=null;
      }
      if (!this.manualOverride.has('faceX')) this.params.faceX = lerp(this.params.faceX, clamp(targetFaceX, -30, 30), followLerp);
      if (!this.manualOverride.has('faceY')) this.params.faceY = lerp(this.params.faceY, clamp(targetFaceY, -30, 30), followLerp);
      if (!this.manualOverride.has('faceZ')) this.params.faceZ = lerp(this.params.faceZ, clamp(targetFaceZ, -25, 25), followLerp);
      if (!this.manualOverride.has('bodyX')) this.params.bodyX = lerp(this.params.bodyX, clamp(targetBodyX, -15, 15), followLerp);
      if (!this.manualOverride.has('bodyZ')) this.params.bodyZ = lerp(this.params.bodyZ, clamp(targetBodyZ, -15, 15), followLerp);
      if (!this.manualOverride.has('gazeX')) this.params.gazeX = lerp(this.params.gazeX, clamp(targetGazeX, -1, 1), followLerp);
      if (!this.manualOverride.has('gazeY')) this.params.gazeY = lerp(this.params.gazeY, clamp(targetGazeY, -1, 1), followLerp);

      // 自动眨眼
      let blinkMul = 1.0;
      if (this.toggles.autoBlink && this.activeExpr !== 'sleepy') {
        if (!this.blink.active) {
          this.blink.timer -= dt;
          if (this.blink.timer <= 0) {
            this.blink.active = true;
            this.blink.phase = 0;
          }
        } else {
          this.blink.phase += dt;
          const closeT = 0.075, holdT = 0.035, openT = 0.115;
          if (this.blink.phase < closeT) {
            blinkMul = 1.0 - this.blink.phase / closeT;
          } else if (this.blink.phase < closeT + holdT) {
            blinkMul = 0.0;
          } else if (this.blink.phase < closeT + holdT + openT) {
            blinkMul = (this.blink.phase - closeT - holdT) / openT;
          } else {
            this.blink.active = false;
            this.blink.timer = Math.random() < 0.18 ? 0.25 : 2.3 + Math.random() * 3.1;
            blinkMul = 1.0;
          }
        }
      }

      const breathPhase = this.toggles.breathing ? Math.sin(this.time * 1.95) : 0;
      const breathVal = breathPhase * this.params.breath;

      // 物理弹簧子步解算
      const subSteps = 2;
      const sdt = safeDt / subSteps;

      const dFaceX = (this.params.faceX - this.prevState.faceX) / Math.max(safeDt, 1e-4);
      const dFaceY = (this.params.faceY - this.prevState.faceY) / Math.max(safeDt, 1e-4);
      const dFaceZ = (this.params.faceZ - this.prevState.faceZ) / Math.max(safeDt, 1e-4);
      const dBodyX = (this.params.bodyX - this.prevState.bodyX) / Math.max(safeDt, 1e-4);
      const dBodyZ = (this.params.bodyZ - this.prevState.bodyZ) / Math.max(safeDt, 1e-4);
      const dBreath = (breathVal - this.prevState.breathVal) / Math.max(safeDt, 1e-4);

      const effWind = clamp(this.params.wind + motionWindBoost, 0, 2.2);
      const windGust = effWind * (0.65 + 0.35 * Math.sin(this.time * 2.1) + 0.18 * Math.sin(this.time * 4.7));
      const pMaster = this.toggles.physics ? this.params.physMaster : 0;

      // 角色整身移动惯性力（拖动空白区时衣服/头发/胸口真实拖尾摆动！）
      const dragInertX = clamp(-moveVX * 2.8, -5.0, 5.0);
      const dragInertY = clamp(moveVY * 2.8, -5.0, 5.0);

      for (let s = 0; s < subSteps; s++) {
        this.springs.bounceY.step(0, 0, sdt);
        const bounceVel = this.springs.bounceY.v;

        // 局部拉扯弹簧
        this.springs.pullX.step(this.pointer.pullTargetX, 0, sdt);
        this.springs.pullY.step(this.pointer.pullTargetY, 0, sdt);

        const hairGravityX = -this.params.faceZ * 0.025 + windGust * 0.45;
        this.springs.hairFrontX.step(hairGravityX, -dFaceX * 0.08 - dFaceZ * 0.06 + dragInertX * 1.4, sdt);
        this.springs.hairFrontY.step(0, -dFaceY * 0.06 - bounceVel * 0.28 + dragInertY * 1.2, sdt);
        this.springs.hairAhoge.step(hairGravityX * 1.4, -dFaceX * 0.14 - dFaceY * 0.1 - bounceVel * 0.45 + dragInertX * 2.2, sdt);

        const backWindL = windGust * (0.72 + 0.28 * Math.sin(this.time * 3.1));
        const backWindR = windGust * (0.78 + 0.22 * Math.cos(this.time * 2.7 + 0.8));
        this.springs.hairBackLX.step(backWindL - this.params.bodyZ * 0.03, -dBodyX * 0.14 - dFaceX * 0.06 + dragInertX * 2.1, sdt);
        this.springs.hairBackRX.step(backWindR - this.params.bodyZ * 0.03, -dBodyX * 0.14 - dFaceX * 0.06 + dragInertX * 2.1, sdt);
        this.springs.hairBackY.step(0, -bounceVel * 0.36 - dBreath * 0.25 + dragInertY * 1.6, sdt);

        // 胸口物理
        const chestTargetY = -breathVal * 0.28;
        const chestImpulseY = -bounceVel * 0.65 - dBreath * 1.15 - Math.abs(dBodyX) * 0.04 + dragInertY * 2.4;
        const chestImpulseX = -dBodyX * 0.22 - dBodyZ * 0.15 + dragInertX * 1.8;
        this.springs.chestY.step(chestTargetY, chestImpulseY, sdt);
        this.springs.chestX.step(-this.params.bodyZ * 0.022, chestImpulseX, sdt);
        this.springs.chestRPhase.step(chestTargetY * 1.05, chestImpulseY * 0.92 + chestImpulseX * 0.25, sdt);

        // 衣服双袖与裙摆物理
        const sleeveWindL = windGust * (0.65 + 0.35 * Math.sin(this.time * 2.8 + 0.4));
        const sleeveWindR = windGust * (0.75 + 0.25 * Math.sin(this.time * 2.4 + 1.5));
        this.springs.sleeveLX.step(sleeveWindL - this.params.bodyZ * 0.035, -dBodyX * 0.18 - bounceVel * 0.18 + dragInertX * 2.5, sdt);
        this.springs.sleeveRX.step(sleeveWindR - this.params.bodyZ * 0.04, -dBodyX * 0.20 + bounceVel * 0.22 + dragInertX * 2.6, sdt);
        this.springs.skirtX.step(windGust * 0.85 - this.params.bodyZ * 0.045, -dBodyX * 0.22 + dragInertX * 2.8, sdt);

        this.springs.wingFlap.step(breathVal * 0.55, -bounceVel * 0.35 + dragInertY * 1.4, sdt);
        this.springs.tailSway.step(Math.sin(this.time * 1.35) * 0.42 + windGust * 0.25, -dBodyX * 0.15 + dragInertX * 2.0, sdt);
      }

      this.prevState.faceX = this.params.faceX;
      this.prevState.faceY = this.params.faceY;
      this.prevState.faceZ = this.params.faceZ;
      this.prevState.bodyX = this.params.bodyX;
      this.prevState.bodyZ = this.params.bodyZ;
      this.prevState.breathVal = breathVal;
      this.prevState.charX = this.charPos.x;
      this.prevState.charY = this.charPos.y;

      for (const k of ['faceX', 'faceY', 'faceZ', 'eyeL', 'eyeR', 'gazeX', 'gazeY', 'brow', 'mouth', 'blush', 'bodyX', 'bodyZ']) {
        this.syncSliderUI(k, this.params[k]);
      }

      const eyeSquint = 1.0 - this.react.squint * 0.72;
      const voicePlaying=this.voice && !this.voice.paused && !this.voice.ended;
      const audioFrame=voicePlaying?this.voiceEnvelope.frames[Math.floor(this.voice.currentTime*this.voiceEnvelope.rate)]:null;
      if(this.voice && this.motion.name==='talk')motionMouth=audioFrame?.[0] || 0;
      return {
        time: this.time,
        faceX: this.params.faceX / 30,
        faceY: this.params.faceY / 30,
        faceZ: (this.params.faceZ * Math.PI) / 180,
        bodyX: this.params.bodyX / 15,
        bodyZ: (this.params.bodyZ * Math.PI) / 180,
        eyeL: clamp(this.params.eyeL * blinkMul * eyeSquint, 0, 1),
        eyeR: clamp(this.params.eyeR * blinkMul * eyeSquint, 0, 1),
        gazeX: this.params.gazeX,
        gazeY: this.params.gazeY,
        brow: clamp(this.params.brow + this.react.surprise * 0.65, -1, 1),
        mouth: clamp(this.conversation?this.conversation.mouth:voicePlaying ? (audioFrame?.[0]||0) : Math.max(this.params.mouth, motionMouth, this.react.surprise * 0.45), 0, 1),
        blush: clamp(this.params.blush + this.react.blushBoost, 0, 1),
        breath: breathVal,
        wind: effWind,
        pHair: pMaster * this.params.physHair,
        pCloth: pMaster * this.params.physCloth,
        pChest: this.currentChar?.rigidArmor ? 0 : pMaster * this.params.physChest,
        pMaster,
        bounceY: this.springs.bounceY.x * 0.018,
        pullPart: this.react.activePart,
        pullU: this.react.grabU,
        pullV: this.react.grabV,
        pullX: this.springs.pullX.x,
        pullY: this.springs.pullY.x,
        s: this.springs,
      };
    }

    // =========================================================
    // 6. 核心 2.5D 球面锁脸形变 & 部位拉扯形变算法
    // =========================================================
    deformLayer(layer, st) {
      const cfg = this.currentChar;
      const lm = cfg.landmarks;
      const aspect = cfg.aspect;
      const mesh = layer.mesh;
      const uv = mesh.baseUV;
      const out = mesh.deformedPos;
      const n = mesh.vertCount;

      const bodyPivotX = lm.bodyPivot.x;
      const bodyPivotY = lm.bodyPivot.y;
      const bodyShiftX = st.bodyX * 0.020;
      const bodyShiftY = st.bounceY - st.breath * 0.0045;
      const cosB = Math.cos(st.bodyZ * 0.42);
      const sinB = Math.sin(st.bodyZ * 0.42);

      const headPivotX = lm.headPivot.x;
      const headPivotY = lm.headPivot.y;
      const faceCX = lm.faceCenter.x;
      const faceCY = lm.faceCenter.y;
      const faceRx = lm.faceRx || 0.074;
      const faceRy = lm.faceRy || 0.048;

      // 统一头部 3D 球面转角（保证五官永远严丝合缝贴在脸廓内部，绝不飞出！）
      const yaw = st.faceX * (cfg.headYawGain ?? 0.34);
      const pitch = st.faceY * (cfg.headPitchGain ?? 0.24);
      const cosYaw = Math.cos(yaw);
      const sinYaw = Math.sin(yaw);
      const cosPitch = Math.cos(pitch);
      const sinPitch = Math.sin(pitch);
      const cosH = Math.cos(st.faceZ * 0.82 + st.bodyZ * 0.35);
      const sinH = Math.sin(st.faceZ * 0.82 + st.bodyZ * 0.35);

      // ★ 精确计算变形后颈部关节 (headPivot) 的实时坐标，让头部与颈部 100% 数学焊死，绝不分离！ ★
      const neckStandW = cfg.rigidArmor ? 1 : smoothstep(0.96, 0.28, headPivotY);
      const neckTorsoW = cfg.rigidArmor ? 1 : smoothstep(0.60, 0.20, headPivotY);
      const neckAngle = st.bodyZ * 0.45 * neckStandW;
      const dxN = (headPivotX - bodyPivotX) * aspect;
      const dyN = headPivotY - bodyPivotY;
      const rotNeckX = bodyPivotX + (dxN * Math.cos(neckAngle) - dyN * Math.sin(neckAngle)) / aspect;
      const rotNeckY = bodyPivotY + (dxN * Math.sin(neckAngle) + dyN * Math.cos(neckAngle));
      const deformedNeckX = rotNeckX + bodyShiftX * neckStandW + st.bodyX * 0.008 * neckTorsoW;
      const deformedNeckY = rotNeckY + bodyShiftY * neckStandW - st.breath * 0.0055 * neckTorsoW;

      const headFollowX = (deformedNeckX - headPivotX) + st.faceX * 0.007;
      const headFollowY = (deformedNeckY - headPivotY) - st.faceY * 0.004;
      const surfaceZ = layer.surfaceZ !== undefined ? layer.surfaceZ : 0.0;

      const type = layer.deformType;

      layer.opacity = 1.0;
      if (type === 'eye_open_L') {
        layer.opacity = smoothstep(0.05, 0.28, st.eyeL);
      } else if (type === 'eye_open_R') {
        layer.opacity = smoothstep(0.05, 0.28, st.eyeR);
      } else if (type === 'eye_closed_L') {
        layer.opacity = 1.0 - smoothstep(0.08, 0.36, st.eyeL);
      } else if (type === 'eye_closed_R') {
        layer.opacity = 1.0 - smoothstep(0.08, 0.36, st.eyeR);
      } else if (type === 'mouth_closed') {
        layer.opacity = 1.0 - smoothstep(0.10, 0.42, st.mouth);
      } else if (type === 'mouth_open') {
        layer.opacity = smoothstep(0.08, 0.38, st.mouth);
      } else if (type === 'blush') {
        layer.opacity = clamp(st.blush, 0, 1);
      }

      const rotPoint = (x, y, px, py, c, s) => {
        const dx = (x - px) * aspect;
        const dy = y - py;
        const rx = dx * c - dy * s;
        const ry = dx * s + dy * c;
        return [px + rx / aspect, py + ry];
      };

      const hasPull = Math.abs(st.pullX) + Math.abs(st.pullY) > 0.0003;

      for (let i = 0; i < n; i++) {
        const idx = i * 2;
        let x = uv[idx];
        let y = uv[idx + 1];

        if (type === 'wings_tail') {
          const weightBody = smoothstep(0.98, 0.25, y);
          [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY, cosB, sinB);
          x += bodyShiftX * weightBody;
          y += bodyShiftY * weightBody;

          const wingArea = smoothstep(0.56, 0.32, y);
          const distFromSpine = Math.abs(x - 0.50);
          const wingMask = wingArea * smoothstep(0.14, 0.42, distFromSpine);
          const wingSign = x < 0.50 ? -1 : 1;
          const flap = (st.breath * 0.55 + st.s.wingFlap.x * 0.65 * st.pMaster);
          x += wingSign * wingMask * flap * 0.022;
          y -= wingMask * flap * 0.018;

          const tailMask = smoothstep(0.48, 0.88, y);
          const tailPhase = st.time * 1.9 - y * 5.2;
          const tailWave = (Math.sin(tailPhase) * 0.015 + st.s.tailSway.x * 0.026) * st.pMaster;
          x += tailMask * tailWave;
          y += tailMask * Math.cos(tailPhase) * 0.005 * st.pMaster;

          // 局部拉扯：龙翼或龙尾
          if (hasPull && (st.pullPart === 'wings' || st.pullPart === 'tail')) {
            const w = gauss2D(x - st.pullU, y - st.pullV, 0.22, 0.16);
            x += st.pullX * w;
            y += st.pullY * w;
          }

          x -= st.faceX * 0.008;
          y -= st.faceY * 0.005;

        } else if (type === 'back_hair') {
          const rootY = lm.hairRootY;
          const hang = smoothstep(rootY, rootY + 0.36, y);
          const tip = Math.pow(hang, 1.35);

          [x, y] = rotPoint(x, y, headPivotX, headPivotY, cosH, sinH);
          x += headFollowX - st.faceX * 0.016 * (1 - tip * 0.3);
          y += headFollowY - st.faceY * 0.008;

          const isLeft = x < faceCX;
          const springX = isLeft ? st.s.hairBackLX.x : st.s.hairBackRX.x;
          const wave1 = Math.sin(st.time * (3.4 + st.wind * 2.2) - y * 15.0 + (isLeft ? 0 : 1.1));
          const wave2 = Math.sin(st.time * (5.6 + st.wind * 3.0) - y * 24.0 + x * 6.0);
          const windAmp = (0.004 + st.wind * 0.024) * st.pHair;
          const swayX = springX * 0.036 * st.pHair + (wave1 * 0.72 + wave2 * 0.28) * windAmp;
          const swayY = st.s.hairBackY.x * 0.012 * st.pHair + Math.abs(swayX) * 0.22;

          x += swayX * tip;
          y += swayY * tip;

          // 局部拉扯：后发长发
          if (hasPull && st.pullPart === 'hair_back') {
            const w = gauss2D(x - st.pullU, y - st.pullV, 0.18, 0.14) * smoothstep(rootY, rootY + 0.12, y);
            x += st.pullX * w;
            y += st.pullY * w;
          }

        } else if (type === 'body_base') {
          // ★ 纯身体底图层：躯干・四肢・胸口物理（拉扯衣服层时本层完全不受衣服拉扯影响！）★
          const standWeight = cfg.rigidArmor ? 1 : smoothstep(0.96, 0.28, y);
          const torsoWeight = cfg.rigidArmor ? 1 : smoothstep(0.60, 0.20, y);
          [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY,
            Math.cos(st.bodyZ * 0.45 * standWeight),
            Math.sin(st.bodyZ * 0.45 * standWeight));
          x += bodyShiftX * standWeight;
          y += bodyShiftY * standWeight;
          x += st.bodyX * 0.008 * torsoWeight;

          // 呼吸
          const ribMask = gauss2D(x - lm.chestCenter.x, y - lm.chestCenter.y, 0.14, 0.08);
          y -= st.breath * 0.0055 * torsoWeight;
          if (!cfg.rigidArmor) x += (x - lm.chestCenter.x) * st.breath * 0.028 * ribMask;

          if (cfg.rigidArmor && uv[idx+1] < lm.collarRimY && Math.abs(uv[idx]-lm.neckCenterX) < lm.neckHalfW*1.5) {
            const weight=1-smoothstep(lm.chinTip.y-.006,lm.collarRimY,uv[idx+1]);
            const nrx=(uv[idx]-faceCX)/faceRx,nry=(uv[idx+1]-faceCY)/faceRy;
            const depth=Math.exp(-.55*(nrx*nrx+nry*nry))*.34;
            let hx=faceCX+(nrx*cosYaw+depth*sinYaw)*faceRx;
            let hy=faceCY+(nry*cosPitch-depth*sinPitch)*faceRy;
            [hx,hy]=rotPoint(hx,hy,headPivotX,headPivotY,cosH,sinH);
            x=lerp(x,hx+headFollowX,weight);y=lerp(y,hy+headFollowY,weight);
          }

          // 胸口物理 + 胸口部位互动拉扯
          const cL = lm.chestL;
          const cR = lm.chestR;
          const wL = gauss2D(x - cL.x, y - cL.y, cL.rx, cL.ry);
          const wR = gauss2D(x - cR.x, y - cR.y, cR.rx, cR.ry);
          const wChest = clamp(wL + wR, 0, 1.0);
          if (wChest > 0.002 && (st.pChest > 0 || st.pullPart === 'chest')) {
            const pC = st.pChest;
            const dyL = st.s.chestY.x * 0.017 * pC;
            const dyR = st.s.chestRPhase.x * 0.017 * pC;
            const dxC = st.s.chestX.x * 0.015 * pC;
            let localDy = (wL * dyL + wR * dyR) / (wL + wR + 1e-5);
            let localDx = dxC;
            if (hasPull && st.pullPart === 'chest') {
              localDx += st.pullX * 0.85;
              localDy += st.pullY * 0.85;
            }
            x += localDx * wChest;
            y += localDy * wChest;
            const squash = clamp(localDy * 2.8, -0.09, 0.09);
            x += (x - lm.chestCenter.x) * squash * wChest;
          }

          // 躯干拖拽现已通过统一骨架扭转带动全身+颈头同步连动，无需局部扯离脖子！

        } else if (type === 'clothes_drape') {
          // ★ 独立飘逸衣服层（穿在身上时跟随身体骨架，拉出阈值脱离后可自由拖拽，拖回身体恢复穿戴！）★
          const ab = this.clothState.attachBlend;
          const standWeight = smoothstep(0.96, 0.28, y) * ab;
          const torsoWeight = smoothstep(0.60, 0.20, y) * ab;
          if (ab > 0.001) {
            [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY,
              Math.cos(st.bodyZ * 0.45 * standWeight),
              Math.sin(st.bodyZ * 0.45 * standWeight));
            x += bodyShiftX * standWeight;
            y += bodyShiftY * standWeight - st.breath * 0.005 * torsoWeight;
            x += st.bodyX * 0.008 * torsoWeight;

            // 若外衣包含胸口抹胸/女仆上衣，穿在身上时同步享受胸口软体弹性物理！
            if (cfg.chestOnClothes) {
              const cL = lm.chestL;
              const cR = lm.chestR;
              const wL = gauss2D(x - cL.x, y - cL.y, cL.rx, cL.ry);
              const wR = gauss2D(x - cR.x, y - cR.y, cR.rx, cR.ry);
              const wChest = clamp(wL + wR, 0, 1.0) * ab;
              if (wChest > 0.002 && (st.pChest > 0 || st.pullPart === 'chest')) {
                const pC = st.pChest;
                const dyL = st.s.chestY.x * 0.017 * pC;
                const dyR = st.s.chestRPhase.x * 0.017 * pC;
                const dxC = st.s.chestX.x * 0.015 * pC;
                let localDy = (wL * dyL + wR * dyR) / (wL + wR + 1e-5);
                let localDx = dxC;
                if (hasPull && st.pullPart === 'chest') {
                  localDx += st.pullX * 0.85;
                  localDy += st.pullY * 0.85;
                }
                x += localDx * wChest;
                y += localDy * wChest;
                const squash = clamp(localDy * 2.8, -0.09, 0.09);
                x += (x - lm.chestCenter.x) * squash * wChest;
              }
            }
          }

          if (st.pCloth > 0) {
            const pCl = st.pCloth;
            const windFactor = 0.004 + st.wind * 0.025;

            const slL = lm.sleeveL;
            if (x > slL.x0 && x < slL.x1 && y > slL.y0 && y < slL.y1) {
              const wX = smoothstep(slL.x0, slL.x0 + 0.04, x) * smoothstep(slL.x1, slL.x1 - 0.04, x);
              const wY = smoothstep(slL.y0, slL.y1, y);
              const w = wX * Math.pow(wY, 1.25);
              const wave = Math.sin(st.time * (3.2 + st.wind * 2.0) - y * 14.0 + x * 5.0);
              x += w * (st.s.sleeveLX.x * 0.036 + wave * windFactor) * pCl;
              y += w * Math.cos(st.time * 3.0 - y * 12.0) * windFactor * 0.28 * pCl;
            }

            const slR = lm.sleeveR;
            if (x > slR.x0 && x < slR.x1 && y > slR.y0 && y < slR.y1) {
              const wX = smoothstep(slR.x0, slR.x0 + 0.04, x) * smoothstep(slR.x1, slR.x1 - 0.04, x);
              const wY = smoothstep(slR.y0, slR.y1, y);
              const w = wX * Math.pow(wY, 1.3);
              const wave = Math.sin(st.time * (2.9 + st.wind * 2.1) - y * 12.5 + 1.2);
              const wave2 = Math.sin(st.time * (5.1 + st.wind * 2.8) - y * 20.0);
              x += w * (st.s.sleeveRX.x * 0.042 + (wave * 0.75 + wave2 * 0.25) * windFactor * 1.3) * pCl;
              y += w * Math.abs(st.s.sleeveRX.x) * 0.009 * pCl;
            }

            const sk = lm.skirt;
            if (y > sk.waistY) {
              const down = smoothstep(sk.waistY, sk.hemY, y);
              const hemEase = Math.pow(down, 1.35);
              const skWave1 = Math.sin(st.time * (2.6 + st.wind * 1.9) - y * 9.5 + x * 4.5);
              const skWave2 = Math.sin(st.time * (4.4 + st.wind * 2.5) - y * 16.0 - x * 3.0);
              const dxSk = (st.s.skirtX.x * 0.032 + (skWave1 * 0.7 + skWave2 * 0.3) * windFactor * 1.2) * pCl;
              x += dxSk * hemEase;
              y += Math.sin(st.time * 2.6 - y * 10.0) * windFactor * 0.20 * hemEase * pCl;
            }
          }

          // 未脱离时的局部拉扯变形
          if (!this.clothState.detached && hasPull) {
            if (st.pullPart === 'sleeve_L') {
              const sl = lm.sleeveL;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.06, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.16, 0.15) * anchorW;
              x += st.pullX * 1.15 * w;
              y += st.pullY * 1.05 * w;
            } else if (st.pullPart === 'sleeve_R') {
              const sl = lm.sleeveR;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.06, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.18, 0.17) * anchorW;
              x += st.pullX * 1.15 * w;
              y += st.pullY * 1.05 * w;
            } else if (st.pullPart === 'skirt') {
              const anchorW = smoothstep(lm.skirt.waistY - 0.02, lm.skirt.waistY + 0.07, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.22, 0.18) * anchorW;
              x += st.pullX * 1.15 * w;
              y += st.pullY * 1.05 * w;
            }
          }

          // 叠加衣服整体脱离偏移量（未脱离时平滑归零，脱离后自由移动！）
          x += this.clothState.offsetX;
          y += this.clothState.offsetY;

        } else if (type === 'body_clothes') {
          const standWeight = smoothstep(0.96, 0.28, y);
          const torsoWeight = smoothstep(0.60, 0.20, y);
          [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY,
            Math.cos(st.bodyZ * 0.45 * standWeight),
            Math.sin(st.bodyZ * 0.45 * standWeight));
          x += bodyShiftX * standWeight;
          y += bodyShiftY * standWeight;
          x += st.bodyX * 0.008 * torsoWeight;

          // 呼吸
          const ribMask = gauss2D(x - lm.chestCenter.x, y - lm.chestCenter.y, 0.14, 0.08);
          y -= st.breath * 0.0055 * torsoWeight;
          x += (x - lm.chestCenter.x) * st.breath * 0.028 * ribMask;

          // ★ 胸口物理 + 胸口部位互动拉扯 ★
          const cL = lm.chestL;
          const cR = lm.chestR;
          const wL = gauss2D(x - cL.x, y - cL.y, cL.rx, cL.ry);
          const wR = gauss2D(x - cR.x, y - cR.y, cR.rx, cR.ry);
          const wChest = clamp(wL + wR, 0, 1.0);
          if (wChest > 0.002 && (st.pChest > 0 || st.pullPart === 'chest')) {
            const pC = st.pChest;
            const dyL = st.s.chestY.x * 0.017 * pC;
            const dyR = st.s.chestRPhase.x * 0.017 * pC;
            const dxC = st.s.chestX.x * 0.015 * pC;
            let localDy = (wL * dyL + wR * dyR) / (wL + wR + 1e-5);
            let localDx = dxC;
            if (hasPull && st.pullPart === 'chest') {
              localDx += st.pullX * 0.85;
              localDy += st.pullY * 0.85;
            }
            x += localDx * wChest;
            y += localDy * wChest;
            const squash = clamp(localDy * 2.8, -0.09, 0.09);
            x += (x - lm.chestCenter.x) * squash * wChest;
          }

          // ★ 衣服物理：广袖与裙摆 ★
          if (st.pCloth > 0) {
            const pCl = st.pCloth;
            const windFactor = 0.0035 + st.wind * 0.022;

            const slL = lm.sleeveL;
            if (x > slL.x0 && x < slL.x1 && y > slL.y0 && y < slL.y1) {
              const wX = smoothstep(slL.x0, slL.x0 + 0.05, x) * smoothstep(slL.x1, slL.x1 - 0.05, x);
              const wY = smoothstep(slL.y0, slL.y1, y);
              const w = wX * Math.pow(wY, 1.3);
              const wave = Math.sin(st.time * (3.2 + st.wind * 2.0) - y * 14.0 + x * 5.0);
              x += w * (st.s.sleeveLX.x * 0.032 + wave * windFactor) * pCl;
              y += w * Math.cos(st.time * 3.0 - y * 12.0) * windFactor * 0.25 * pCl;
            }

            const slR = lm.sleeveR;
            if (x > slR.x0 && x < slR.x1 && y > slR.y0 && y < slR.y1) {
              const wX = smoothstep(slR.x0, slR.x0 + 0.05, x) * smoothstep(slR.x1, slR.x1 - 0.04, x);
              const wY = smoothstep(slR.y0, slR.y1, y);
              const w = wX * Math.pow(wY, 1.35);
              const wave = Math.sin(st.time * (2.9 + st.wind * 2.1) - y * 12.5 + 1.2);
              const wave2 = Math.sin(st.time * (5.1 + st.wind * 2.8) - y * 20.0);
              x += w * (st.s.sleeveRX.x * 0.038 + (wave * 0.75 + wave2 * 0.25) * windFactor * 1.25) * pCl;
              y += w * Math.abs(st.s.sleeveRX.x) * 0.008 * pCl;
            }

            const sk = lm.skirt;
            if (y > sk.waistY) {
              const down = smoothstep(sk.waistY, sk.hemY, y);
              const hemEase = Math.pow(down, 1.45);
              const legDist = Math.abs(x - sk.legX);
              const flareGain = 0.32 + 0.95 * smoothstep(0.04, 0.24, legDist);
              const skWave1 = Math.sin(st.time * (2.6 + st.wind * 1.9) - y * 9.5 + x * 4.5);
              const skWave2 = Math.sin(st.time * (4.4 + st.wind * 2.5) - y * 16.0 - x * 3.0);
              const dxSk = (st.s.skirtX.x * 0.028 + (skWave1 * 0.7 + skWave2 * 0.3) * windFactor * 1.15) * pCl;
              x += dxSk * hemEase * flareGain;
              y += Math.sin(st.time * 2.6 - y * 10.0) * windFactor * 0.18 * hemEase * flareGain * pCl;
            }
          }

          // ★ 衣服局部拖拽拉扯反应（左袖 / 右袖 / 裙摆 / 躯干）★
          if (hasPull) {
            if (st.pullPart === 'sleeve_L') {
              const sl = lm.sleeveL;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.09, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.14, 0.12) * anchorW;
              x += st.pullX * w;
              y += st.pullY * w;
            } else if (st.pullPart === 'sleeve_R') {
              const sl = lm.sleeveR;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.09, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.16, 0.15) * anchorW;
              x += st.pullX * w;
              y += st.pullY * w;
            } else if (st.pullPart === 'skirt') {
              const anchorW = smoothstep(lm.skirt.waistY, lm.skirt.waistY + 0.10, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.20, 0.16) * anchorW;
              x += st.pullX * w;
              y += st.pullY * w;
            } else if (st.pullPart === 'torso') {
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.15, 0.12) * smoothstep(0.95, 0.25, y);
              x += st.pullX * 0.55 * w;
              y += st.pullY * 0.55 * w;
            }
          }

        } else {
          // ===================================================
          // 头部及五官、前发图层：统一 3D 球面锁脸投影（绝不飞出脸廓！）
          // ===================================================

          // 1) 局部表情微形变（均处于头骨局部空间，在球面投影之前应用）
          if (type === 'eye_open_L' || type === 'eye_open_R') {
            const eye = type === 'eye_open_L' ? lm.eyeL : lm.eyeR;
            const openVal = type === 'eye_open_L' ? st.eyeL : st.eyeR;
            const dy = y - eye.y;
            const scaleY = lerp(0.14, 1.0, openVal);
            y = eye.y + eye.ry * 0.22 + (dy - eye.ry * 0.22) * scaleY;
            // 温和的瞳孔视线偏移（严格收敛在眼眶内部，不扯坏外眼角）
            const irisW = gauss2D(x - eye.x, y - eye.y, eye.rx * 0.65, eye.ry * 0.70);
            x += st.gazeX * eye.rx * 0.24 * irisW;
            y -= st.gazeY * eye.ry * 0.22 * irisW;
          } else if (type === 'eye_closed_L' || type === 'eye_closed_R') {
            const openVal = type === 'eye_closed_L' ? st.eyeL : st.eyeR;
            y += (1 - openVal) * 0.0020;
          } else if (type === 'eyebrows') {
            const isLeft = x < faceCX;
            const browCenter = isLeft ? lm.browL : lm.browR;
            const dx = x - browCenter.x;
            y -= st.brow * 0.0052;
            const tilt = (isLeft ? 1 : -1) * st.brow * -0.15;
            y += dx * tilt;
          } else if (type === 'mouth_open') {
            const m = lm.mouth;
            const openS = lerp(0.28, 1.12, st.mouth);
            y = m.y + (y - m.y) * openS;
            x = m.x + (x - m.x) * lerp(0.88, 1.04, st.mouth);
          } else if (type === 'front_hair') {
            // ★ 前发与头部牢牢焊死：发根与发饰根部锁定在头骨上，仅允许发梢、呆毛尖与流苏末端细腻微摆，绝不飞离头部 ★
            const pH = st.pHair;
            if (pH > 0) {
              // 顶部呆毛：仅尖端微弹（根部 y >= ahogeMaxY 锁死为 0）
              if (!layer.noAhoge && y < lm.ahogeMaxY) {
                const ahW = Math.pow(smoothstep(lm.ahogeMaxY, lm.ahogeMinY, y), 1.4);
                x += clamp(st.s.hairAhoge.x * 0.008 * pH, -0.009, 0.009) * ahW;
                y += clamp(Math.abs(st.s.hairAhoge.x) * 0.0025 * pH, 0, 0.004) * ahW;
              }
              // 刘海：上部发根 (y <= bangsRootY + 0.048) 100% 焊死在额头上，仅最下端发梢有柔和飘动
              const lockY = (layer.rootY ?? lm.bangsRootY) + 0.048;
              const tipW = Math.pow(smoothstep(lockY, lockY + 0.075, y), 1.6);
              const windFlutter = Math.sin(st.time * (4.2 + st.wind * 2.6) - y * 26.0 + x * 14.0)
                                * (0.0009 + st.wind * 0.0042) * pH;
              const bangDX = clamp(st.s.hairFrontX.x * 0.0055 * pH + windFlutter, -0.0075, 0.0075);
              const bangDY = clamp(st.s.hairFrontY.x * 0.0025 * pH, -0.0035, 0.0035);

              // 可选：发饰流苏末端轻摆（仅配置了 tassel 的角色启用）
              let tasselDX = 0;
              let tasselTip = 0;
              if (lm.tassel) {
                tasselTip = smoothstep(0.132, 0.188, y) * gauss2D(x - lm.tassel.x, y - 0.165, 0.032, 0.035);
                tasselDX = clamp((st.s.hairFrontX.x * 0.009 + windFlutter * 1.4) * pH, -0.011, 0.011);
              }

              x += bangDX * tipW + tasselDX * tasselTip;
              y += bangDY * tipW;
            }
            // 摸头互动时仅让发梢轻微随手柔顺弯折，发根绝不脱离头骨
            if (hasPull && st.pullPart === 'head') {
              const tipMask = smoothstep(lm.bangsRootY + 0.042, lm.bangsRootY + 0.11, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.11, 0.09) * tipMask;
              x += clamp(st.pullX * 0.28, -0.007, 0.007) * w;
              y += clamp(st.pullY * 0.22, -0.005, 0.005) * w;
            }
          }

          // 2) ★ 统一 3D 球面锁脸投影 ★
          // 脸底(surfaceZ=0)、红晕(0.015)、眼睛/眉/嘴(0.04~0.05)、前发(0.14)
          // 全部绕同一个 3D 球面曲率转动，确保五官与脸廓之间永不发生穿帮或飞出！
          const rx = (x - faceCX) / faceRx;
          const ry = (y - faceCY) / faceRy;
          const r2 = rx * rx + ry * ry;
          const dome = Math.exp(-0.55 * r2);
          const zLocal = dome * 0.34 + surfaceZ * Math.max(dome, 0.25);

          const nx = rx * cosYaw + zLocal * sinYaw;
          const ny = ry * cosPitch - zLocal * sinPitch;
          x = faceCX + nx * faceRx;
          y = faceCY + ny * faceRy;

          // 3) 头部 Z 倾斜（绕颈部-下巴枢轴）+ 跟随身体重心与呼吸
          [x, y] = rotPoint(x, y, headPivotX, headPivotY, cosH, sinH);
          x += headFollowX;
          y += headFollowY;
        }

        out[idx] = x;
        out[idx + 1] = y;
      }

      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, mesh.posBuf);
      this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, out);
    }

    // =========================================================
    // 7. 渲染循环
    // =========================================================
    render(st) {
      const gl = this.gl;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!this.currentChar || this.layers.length === 0) return;

      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const res = [this.canvas.width, this.canvas.height];
      const charAspect = [this.currentChar.aspect, 1.0];
      const offX = this.cam.x + this.charPos.x;
      const offY = this.cam.y + this.charPos.y;

      gl.useProgram(this.texProg);
      gl.uniform2fv(gl.getUniformLocation(this.texProg, 'u_resolution'), res);
      gl.uniform2f(gl.getUniformLocation(this.texProg, 'u_camOffset'), offX, offY);
      gl.uniform1f(gl.getUniformLocation(this.texProg, 'u_camZoom'), this.cam.zoom);
      gl.uniform2fv(gl.getUniformLocation(this.texProg, 'u_charAspect'), charAspect);

      const locOpacity = gl.getUniformLocation(this.texProg, 'u_opacity');
      const locClip = gl.getUniformLocation(this.texProg, 'u_clipUV');
      gl.uniform1i(gl.getUniformLocation(this.texProg, 'u_tex'), 0);

      for (const layer of this.layers) {
        if (!layer.visible) continue;
        this.deformLayer(layer, st);
        if (layer.opacity < 0.005) continue;

        gl.uniform1f(locOpacity, layer.opacity);
        const clip = layer.clipUV || [0, 0, 1, 1];
        gl.uniform4f(locClip, clip[0], clip[1], clip[2], clip[3]);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, layer.texture);
        gl.bindVertexArray(layer.mesh.vao);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.mesh.triEbo);
        gl.drawElements(gl.TRIANGLES, layer.mesh.triCount, gl.UNSIGNED_INT, 0);
      }

      if (this.toggles.showMesh) {
        gl.useProgram(this.wireProg);
        gl.uniform2fv(gl.getUniformLocation(this.wireProg, 'u_resolution'), res);
        gl.uniform2f(gl.getUniformLocation(this.wireProg, 'u_camOffset'), offX, offY);
        gl.uniform1f(gl.getUniformLocation(this.wireProg, 'u_camZoom'), this.cam.zoom);
        gl.uniform2fv(gl.getUniformLocation(this.wireProg, 'u_charAspect'), charAspect);
        const locWireColor = gl.getUniformLocation(this.wireProg, 'u_wireColor');

        for (let i = 0; i < this.layers.length; i++) {
          const layer = this.layers[i];
          if (!layer.visible || layer.opacity < 0.05 || layer.procedural) continue;
          const isPink = i % 2 === 0;
          gl.uniform4f(locWireColor, isPink ? 0.96 : 0.45, isPink ? 0.42 : 0.88, isPink ? 0.65 : 1.0, 0.36);
          gl.bindVertexArray(layer.mesh.vao);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.mesh.wireEbo);
          gl.drawElements(gl.LINES, layer.mesh.wireCount, gl.UNSIGNED_INT, 0);
        }
      }

      gl.bindVertexArray(null);
    }

    loop(now) {
      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
      this.lastFrameTime = now;

      this.fpsAccum += dt;
      this.fpsFrames++;
      if (this.fpsAccum >= 0.4) {
        const fps = Math.round(this.fpsFrames / this.fpsAccum);
        document.getElementById('fps-display').textContent = `${fps} FPS`;
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      const st = this.updateSimulation(dt);
      this.render(st);
      this.canvas.dataset.pose=JSON.stringify({faceX:this.params.faceX,faceY:this.params.faceY,faceZ:this.params.faceZ,bodyX:this.params.bodyX,bodyZ:this.params.bodyZ,mouth:st.mouth,eyeL:st.eyeL,eyeR:st.eyeR,brow:st.brow,blush:st.blush,motion:this.motion.name||this.conversationGesture?.name||null,character:this.currentChar?.id,conversation:this.conversation?.state||null,emotion:this.conversation?.emotion||null,audioTime:this.voice?.currentTime||0,audioPlaying:Boolean(this.voice&&!this.voice.paused&&!this.voice.ended)});

      requestAnimationFrame((t) => this.loop(t));
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.__viewer = new Live2DViewer();
    window.avatar=window.__viewer;
    window.dispatchEvent(new Event('avatar-ready'));
  });
})();
