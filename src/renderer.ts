import { VS, FS_FLOW, FS_ADVECT, FS_FILL, FS_SCENE } from './shaders';
import { PIG, SPEC_W, mixPaint } from './color';

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export const SCENE = { RO: 1, RI: 0.94, CH: 2.1, YB: 1.3, CAP: 12, NOZ_Y: 2.75 };
const LV = 0.036; // mean paint level per unit (10 ml)
const NOZ_X = [-0.5, -0.25, 0, 0.25, 0.5], NOZ_Z = -0.26;
const N = 128, SUB = 10, STEP = 1 / 60;
const toLin = (h: string): V3 => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as V3;

interface Prog { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null }
interface Stream { pig: number; top: number; bot: number; vTop: number; vBot: number; rate: number; released: boolean; inflight: number; col: V3 }
interface Drop { pig: number; y: number; v: number; units: number; col: V3 }
interface Src { x: number; z: number; r: number; w: number; pig: number }
interface Mixing { t: number; dur: number; fin: number[]; finCol: V3; done: () => void; angle: number }

export class Renderer {
  canvas: HTMLCanvasElement;
  gl!: WebGL2RenderingContext;
  ok = false;
  private scene!: Prog; private flow!: Prog; private adv!: Prog; private fill!: Prog;
  private texA: WebGLTexture[] = []; private texB: WebGLTexture[] = []; private texC: WebGLTexture[] = []; private fbo: WebGLFramebuffer[] = [];
  private cur = 0; private label!: WebGLTexture;
  private W = 0; private H = 0; private scale = 1; private cssW = 0; private cssH = 0;
  private pigLin: V3[] = PIG.map((_, i) => { const a = [0, 0, 0, 0, 0]; a[i] = 1; return mixPaint(a)!.lin as V3; });
  private bg: V3 = toLin('#f3f2ef');
  private units = 0;                // paint that has landed
  private streams: Stream[] = []; private drops: Drop[] = []; private srcs: Src[] = [];
  private mixing: Mixing | null = null;
  private camT = 0; private headY = 0; private canX = 0; private canAnim: { t: number; mid: () => void; mid2: boolean } | null = null;
  private pad = { on: false, slide: 0, angle: 0, tip: [0, 0] as [number, number], tipV: [0, 0] as [number, number], col: [0.5, 0.5, 0.5] as V3, out: false };
  private acc = 0; private last = 0; private idle = 0; private dirty = true; private time = 0;
  private ft: number[] = []; private slowFor = 0; private fastFor = 0; private scaleCeil = 1;
  reduced = false;
  private view = { dx: 0, dy: 0, w: 0, h: 0 };
  /** Fit the tin into a sub-rectangle of the canvas (css px, relative to the canvas centre). */
  setView(dx: number, dy: number, w: number, h: number) { this.view = { dx, dy, w, h }; this.dirty = true; }
  onFrame: (() => void) | null = null;
  private eye: V3 = [0, 3, 3]; private fw: V3 = [0, 0, -1]; private rt: V3 = [1, 0, 0]; private up: V3 = [0, 1, 0]; private tan = 0.36;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; });
    canvas.addEventListener('webglcontextrestored', () => { this.init(); this.dirty = true; });
    this.init();
    new ResizeObserver(() => { this.resize(); }).observe(canvas);
    this.resize();
    const loop = (now: number) => { this.tick(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  private init() {
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) return;
    this.gl = gl;
    const f32 = !!gl.getExtension('EXT_color_buffer_float') && !!gl.getExtension('OES_texture_float_linear');
    if (!f32 && !gl.getExtension('EXT_color_buffer_half_float') && !gl.getExtension('EXT_color_buffer_float')) return;
    const mk = (fs: string): Prog => {
      const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || 'shader'); return o; };
      const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
      const cache = new Map<string, WebGLUniformLocation | null>();
      return { p, u: (n) => { if (!cache.has(n)) cache.set(n, gl.getUniformLocation(p, n)); return cache.get(n)!; } };
    };
    this.scene = mk(FS_SCENE); this.flow = mk(FS_FLOW); this.adv = mk(FS_ADVECT); this.fill = mk(FS_FILL);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ifmt = f32 ? gl.RGBA32F : gl.RGBA16F, type = f32 ? gl.FLOAT : gl.HALF_FLOAT;
    const tex = () => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, N, N, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    this.texA = []; this.texB = []; this.texC = []; this.fbo = [];
    for (let i = 0; i < 2; i++) {
      this.texA.push(tex()); this.texB.push(tex()); this.texC.push(tex());
      const fb = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texA[i], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.texB[i], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, this.texC[i], 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
      this.fbo.push(fb);
    }
    this.clearSim();
    this.label = gl.createTexture()!;
    this.drawLabel();
    // constant uniforms
    gl.useProgram(this.scene.p);
    const ks: number[] = []; PIG.forEach((p) => ks.push(...p.KS));
    gl.uniform1fv(this.scene.u('uKS'), ks);
    gl.uniform3fv(this.scene.u('uSW'), SPEC_W);
    gl.uniform1fv(this.scene.u('uStr'), PIG.map((p) => p.str));
    gl.uniform3fv(this.scene.u('uPigC'), this.pigLin.flat());
    gl.uniform3fv(this.scene.u('uBg'), this.bg);
    gl.uniform1f(this.scene.u('uN'), N);
    gl.uniform1i(this.scene.u('uA'), 0); gl.uniform1i(this.scene.u('uB'), 1); gl.uniform1i(this.scene.u('uLabel'), 2); gl.uniform1i(this.scene.u('uC'), 3);
    for (const pr of [this.flow, this.adv, this.fill]) { gl.useProgram(pr.p); gl.uniform1i(pr.u('uA'), 0); gl.uniform1i(pr.u('uB'), 1); gl.uniform1i(pr.u('uC'), 3); gl.uniform1f(pr.u('uN'), N); }
    this.ok = true;
  }

  private brand: { emblem?: HTMLImageElement; word?: HTMLImageElement } = {};
  /** Brand artwork for the tin's printed label. */
  setBrand(emblem: HTMLImageElement, word: HTMLImageElement) { this.brand = { emblem, word }; this.drawLabel(); }
  drawLabel() {
    // The canvas wraps once around the pail: 4096 px = mean circumference, 1408 px = height (2.1),
    // so one pixel is roughly square on the can. The front of the pail is the canvas centre.
    const W = 4096, Hh = 1408, c = document.createElement('canvas'); c.width = W; c.height = Hh;
    const x = c.getContext('2d')!;
    const top = 26, foot = 30, redEnd = Hh * 0.37;
    const yg = x.createLinearGradient(0, redEnd, 0, Hh);                     // warm yellow body
    yg.addColorStop(0, '#f6b400'); yg.addColorStop(1, '#ef9f00');
    x.fillStyle = yg; x.fillRect(0, 0, W, Hh);
    const rg = x.createLinearGradient(0, 0, 0, redEnd);                       // red shoulder
    rg.addColorStop(0, '#e1251b'); rg.addColorStop(1, '#d41f1a');
    x.fillStyle = rg; x.fillRect(0, 0, W, redEnd);
    x.fillStyle = 'rgba(0,0,0,.10)';                                          // soft shading in the pressed beads
    for (const v of [0.045, 0.14, 0.215]) x.fillRect(0, Hh * v - 6, W, 12);
    x.clearRect(0, 0, W, top); x.clearRect(0, Hh - foot, W, foot);            // bare tin at the rim and foot
    const { emblem, word } = this.brand;
    if (emblem) { const h = Hh * 0.36, w = (h * emblem.width) / emblem.height; x.drawImage(emblem, W / 2 - w / 2, Hh * 0.4, w, h); }
    if (word) { const w = 1000, h = (w * word.height) / word.width; x.drawImage(word, W / 2 - w / 2, Hh * 0.77, w, h); }
    const gl = this.gl; if (!gl) return;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.label);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.dirty = true;
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    this.cssW = r.width; this.cssH = r.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * (window.visualViewport?.scale || 1);
    let s = dpr * this.scale;
    const maxPx = 2.4e6; if (r.width * r.height * s * s > maxPx) s = Math.sqrt(maxPx / (r.width * r.height));
    this.W = Math.max(1, Math.round(r.width * s)); this.H = Math.max(1, Math.round(r.height * s));
    if (this.canvas.width !== this.W || this.canvas.height !== this.H) { this.canvas.width = this.W; this.canvas.height = this.H; }
    this.dirty = true;
  }

  // ── public API ──
  get level() { return this.units * LV; }
  surfaceY() { return SCENE.YB + this.level; }
  busy() { return !!(this.mixing || this.canAnim || this.streams.length || this.drops.length); }
  pourStart(pig: number) {
    this.streams.push({ pig, top: SCENE.NOZ_Y, bot: SCENE.NOZ_Y, vTop: 0, vBot: 0.4, rate: 0.35, released: false, inflight: 0, col: this.pigLin[pig] });
    if (this.streams.length > 2) this.streams.shift();
    this.idle = 0;
  }
  pourRate(rate: number) { const s = this.streams.find((x) => !x.released); if (s) s.rate = rate; }
  pourAdd(units: number) { const s = this.streams.find((x) => !x.released); if (s) s.inflight += units; }
  pourStop() { const s = this.streams.find((x) => !x.released); if (s) { s.released = true; s.vTop = 0.3; } }
  drop(pig: number, units: number) { this.drops.push({ pig, y: SCENE.NOZ_Y - 0.02, v: 0.3, units, col: this.pigLin[pig] }); if (this.drops.length > 6) this.drops.shift(); this.idle = 0; }
  mix(amounts: number[], dur: number, done: () => void) {
    const tot = amounts.reduce((a, b) => a + b, 0);
    const fin = amounts.map((v) => v / tot);
    // land anything still in flight first
    this.streams.forEach((s) => { this.units += s.inflight; this.srcs.push({ x: NOZ_X[s.pig], z: NOZ_Z, r: 0.06, w: this.peak(s.inflight, 0.06), pig: s.pig }); });
    this.drops.forEach((d) => { this.units += d.units; this.srcs.push({ x: NOZ_X[d.pig], z: NOZ_Z, r: 0.05, w: this.peak(d.units, 0.05), pig: d.pig }); });
    this.streams = []; this.drops = [];
    this.mixing = { t: 0, dur, fin, finCol: mixPaint(amounts)!.lin as V3, done, angle: 0 };
    this.pad = { on: true, slide: 0, angle: -0.6, tip: [0, 0], tipV: [0, 0], col: this.mixing.finCol.map((v) => v * 0.6 + 0.2) as V3, out: false };
    this.idle = 0;
  }
  /** Uniform paint of the given amounts (restoring a finished color). */
  fillUniform(amounts: number[]) {
    const tot = amounts.reduce((a, b) => a + b, 0); this.units = tot;
    if (!this.ok || !tot) { this.clearSim(); return; }
    const gl = this.gl, c = amounts.map((v) => v / tot);
    gl.useProgram(this.fill.p);
    gl.uniform4f(this.fill.u('uCA'), c[0], c[1], c[2], c[3]); gl.uniform1f(this.fill.u('uCB'), c[4]);
    gl.uniform1f(this.fill.u('uLvl'), tot * LV);
    for (let i = 0; i < 2; i++) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[i]); gl.viewport(0, 0, N, N); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    this.dirty = true; this.idle = 0;
  }
  clear() { this.units = 0; this.streams = []; this.drops = []; this.srcs = []; this.mixing = null; this.pad.on = false; this.clearSim(); this.dirty = true; }
  /** Slide the old tin away and a fresh one in; `mid` runs when the old tin is off screen. */
  freshCan(mid: () => void) { this.canAnim = { t: 0, mid, mid2: false }; this.idle = 0; }
  project(p: V3) {
    const v = sub(p, this.eye), z = dot(v, this.fw);
    const asp = this.cssW / this.cssH;
    return { x: (dot(v, this.rt) / (z * this.tan * asp) * 0.5 + 0.5) * this.cssW + this.view.dx, y: (0.5 - dot(v, this.up) / (z * this.tan) * 0.5) * this.cssH + this.view.dy };
  }
  tinRect() {
    const y = this.surfaceY(), c = this.project([0, y, 0]), r = this.project([SCENE.RI, y, 0]), f = this.project([0, y, SCENE.RI]);
    return { x: c.x, y: c.y, rw: Math.abs(r.x - c.x), rh: Math.abs(f.y - c.y) };
  }

  private peak(units: number, r: number) { return (units * LV * Math.PI * SCENE.RI * SCENE.RI) / (2 * Math.PI * r * r); }
  private clearSim() {
    const gl = this.gl; if (!gl || !this.fbo.length) return;
    gl.clearColor(0, 0, 0, 0);
    for (const fb of this.fbo) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.clear(gl.COLOR_BUFFER_BIT); }
  }

  // ── per frame ──
  private tick(now: number) {
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016); this.last = now;
    if (!this.ok) return;
    this.update(dt);
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < 3) { this.simStep(); this.acc -= STEP; steps++; }
    if (this.acc > STEP) this.acc = 0;
    const active = this.busy() || this.idle < 3.5;
    this.idle += dt;
    if (active || this.dirty) {
      const t0 = performance.now();
      this.render();
      this.adapt(dt, performance.now() - t0);
      this.dirty = false;
      this.onFrame?.();
    }
  }

  private update(dt: number) {
    this.time += dt;
    const S = SCENE, surf = this.surfaceY();
    // streams
    for (const s of this.streams) {
      const land = surf + 0.005;
      if (s.bot > land) { s.vBot += 7 * dt; s.bot = Math.max(land, s.bot - s.vBot * dt); }
      if (s.released) { s.vTop += 7 * dt; s.top -= s.vTop * dt; }
      if (s.bot <= land + 1e-4 && s.inflight > 0) {
        const dep = s.released ? s.inflight * Math.min(1, dt * 10) : Math.min(s.inflight, s.inflight * dt * 9 + s.rate * dt * 0.2);
        s.inflight -= dep; this.units += dep;
        const r = 0.045 + 0.03 * Math.min(1, s.rate);
        this.srcs.push({ x: NOZ_X[s.pig], z: NOZ_Z, r, w: this.peak(dep, r), pig: s.pig });
      }
    }
    this.streams = this.streams.filter((s) => {
      if (s.released && s.top <= s.bot + 0.01) {
        if (s.inflight > 0) { this.units += s.inflight; this.srcs.push({ x: NOZ_X[s.pig], z: NOZ_Z, r: 0.06, w: this.peak(s.inflight, 0.06), pig: s.pig }); }
        return false;
      }
      return true;
    });
    for (const d of this.drops) { d.v += 7 * dt; d.y -= d.v * dt; }
    this.drops = this.drops.filter((d) => {
      if (d.y > surf + 0.01) return true;
      this.units += d.units; this.srcs.push({ x: NOZ_X[d.pig], z: NOZ_Z, r: 0.045, w: this.peak(d.units, 0.045), pig: d.pig });
      return false;
    });
    // mixing choreography: camera to top view, head lifts, paddle slides in, stirs, slides out
    const m = this.mixing;
    let camGoal = 0;
    if (m) {
      m.t += dt; const k = m.t / m.dur;
      camGoal = k < 0.88 ? 1 : 0;
      const pad = this.pad;
      pad.slide = clamp01(k < 0.5 ? (m.t - 0.35 * (this.reduced ? 0.3 : 1)) / (this.reduced ? 0.25 : 0.7) : (m.dur * 0.86 - m.t) / (this.reduced ? 0.25 : 0.6));
      const om = (this.reduced ? 9 : 6) * Math.sin(Math.PI * clamp01(k * 1.05));
      const a0 = pad.angle; pad.angle += om * dt * 0.75;
      const rr = 0.42 + 0.08 * Math.sin(m.t * 2.3);
      const tip: [number, number] = [Math.cos(pad.angle) * rr, Math.sin(pad.angle) * rr];
      pad.tipV = [(tip[0] - pad.tip[0]) / Math.max(dt, 1e-3), (tip[1] - pad.tip[1]) / Math.max(dt, 1e-3)];
      pad.tip = tip; void a0;
      m.angle = om;
      if (m.t >= m.dur) { const done = m.done; this.mixing = null; pad.on = false; done(); }
    }
    const sp = this.reduced ? 6 : 2.2;
    this.camT += (camGoal - this.camT) * Math.min(1, dt * sp);
    this.headY = ease(clamp01(this.camT)) * 3.4;
    // fresh-can slide
    if (this.canAnim) {
      const a = this.canAnim; a.t += dt / (this.reduced ? 0.4 : 1.0);
      if (a.t < 0.5) this.canX = -3.2 * ease(a.t * 2);
      else { if (!a.mid2) { a.mid2 = true; a.mid(); } this.canX = 3.2 * (1 - ease((a.t - 0.5) * 2)); }
      if (a.t >= 1) { this.canX = 0; this.canAnim = null; }
    }
    // camera
    const fw = this.view.w || this.cssW, fh = this.view.h || this.cssH;
    const asp = fw / Math.max(1, fh), t = ease(clamp01(this.camT));
    const eye = lerp3([0, 5.4, 4.6], [0, 7.0, 0.4], t), tgt = lerp3([0, 1.55, -0.1], [0, 1.6, 0], t);
    let tan = lerp(0.32, 0.3, t);
    tan = Math.max(tan, lerp(0.35, 0.31, t) / asp) * (this.cssH / Math.max(1, fh));
    this.eye = eye; this.fw = norm(sub(tgt, eye)); this.rt = norm(cross(this.fw, [0, 1, 0])); this.up = cross(this.rt, this.fw); this.tan = tan;
  }

  private simStep() {
    const gl = this.gl;
    gl.viewport(0, 0, N, N);
    const m = this.mixing;
    const bind = () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texA[this.cur]); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texB[this.cur]); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texC[this.cur]); };
    if (m && this.pad.on) {
      gl.useProgram(this.adv.p);
      gl.uniform1f(this.adv.u('uDt'), STEP); gl.uniform1f(this.adv.u('uOm'), m.angle * 0.75); gl.uniform1f(this.adv.u('uT'), m.t);
      const sl = this.pad.slide;
      gl.uniform2f(this.adv.u('uTip'), this.pad.tip[0], this.pad.tip[1]);
      gl.uniform2f(this.adv.u('uTipV'), this.pad.tipV[0] * sl, this.pad.tipV[1] * sl);
      bind(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[1 - this.cur]); gl.drawArrays(gl.TRIANGLES, 0, 3); this.cur = 1 - this.cur;
    }
    gl.useProgram(this.flow.p);
    const f = this.flow;
    gl.uniform1f(f.u('uK'), 4e4 / (60 * SUB)); gl.uniform1f(f.u('uK1'), 14 / (60 * SUB));
    let mixAmt = 0.00004, finW = 0;
    if (m) { const k = m.t / m.dur; mixAmt = 0.002 + 0.05 * clamp01(k * 1.3); finW = clamp01((k - 0.62) / 0.3) * 0.08; }
    gl.uniform1f(f.u('uMix'), mixAmt / SUB * 4); gl.uniform1f(f.u('uFinW'), finW);
    if (m) { gl.uniform4f(f.u('uFinA'), m.fin[0], m.fin[1], m.fin[2], m.fin[3]); gl.uniform1f(f.u('uFinB'), m.fin[4]); }
    const srcs = this.srcs.splice(0, 4);
    gl.uniform1i(f.u('uNS'), srcs.length);
    if (srcs.length) {
      const S = new Float32Array(16), P = new Float32Array(4);
      srcs.forEach((s, i) => { S.set([s.x + 0, s.z, s.r, s.w / SUB], i * 4); P[i] = s.pig; });
      gl.uniform4fv(f.u('uS'), S); gl.uniform1fv(f.u('uSP'), P);
    }
    for (let i = 0; i < SUB; i++) {
      bind(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[1 - this.cur]); gl.drawArrays(gl.TRIANGLES, 0, 3); this.cur = 1 - this.cur;
    }
    if (this.srcs.length > 12) this.srcs.length = 0;
  }

  private render() {
    const gl = this.gl, s = this.scene;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.W, this.H);
    gl.useProgram(s.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texA[this.cur]);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texB[this.cur]);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.label);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texC[this.cur]);
    gl.uniform2f(s.u('uRes'), this.W, this.H); const px = this.W / Math.max(1, this.cssW); gl.uniform2f(s.u('uOff'), -this.view.dx * px, this.view.dy * px);
    gl.uniform3fv(s.u('uEye'), this.eye); gl.uniform3fv(s.u('uFw'), this.fw); gl.uniform3fv(s.u('uRt'), this.rt); gl.uniform3fv(s.u('uUp'), this.up);
    gl.uniform1f(s.u('uTan'), this.tan);
    gl.uniform1f(s.u('uCanX'), this.canX); gl.uniform1f(s.u('uHeadY'), this.headY);
    const busy = this.streams.length || this.drops.length || this.mixing;
    gl.uniform1f(s.u('uHMax'), this.units > 0 ? Math.min(SCENE.CH - SCENE.YB - 0.02, 0.05 + this.level * 2.2 + (busy ? 0.14 : 0)) : 0);
    const st = new Float32Array(8), sr = new Float32Array(4), sc = new Float32Array(6);
    this.streams.slice(-2).forEach((x, i) => {
      st.set([NOZ_X[x.pig] + this.canX * 0, NOZ_Z, x.top, x.bot - 0.02], i * 4);
      const r = 0.011 + 0.018 * clamp01((x.rate - 0.35) / 0.7);
      sr.set([r, r * 0.62], i * 2); sc.set(x.col, i * 3);
    });
    gl.uniform4fv(s.u('uSt'), st); gl.uniform2fv(s.u('uStR'), sr); gl.uniform3fv(s.u('uStC'), sc);
    const dr = new Float32Array(24), dc = new Float32Array(18);
    this.drops.forEach((d, i) => { dr.set([NOZ_X[d.pig], d.y, NOZ_Z, 0.022], i * 4); dc.set(d.col, i * 3); });
    gl.uniform4fv(s.u('uDr'), dr); gl.uniform3fv(s.u('uDrC'), dc); gl.uniform1i(s.u('uNDr'), this.drops.length);
    const pad = this.pad;
    gl.uniform1f(s.u('uPadOn'), pad.on && pad.slide > 0 ? 1 : 0);
    if (pad.on) {
      const half: V3 = [0.62, 0.014, 0.065];
      const a = pad.angle;
      const D = norm([0.82 + 0.12 * Math.cos(a), 0.62, 0.42 + 0.12 * Math.sin(a)]);
      const tip: V3 = [pad.tip[0] + this.canX, this.surfaceY() - 0.035, pad.tip[1]];
      const off = (1 - ease(pad.slide)) * 1.6;
      const C: V3 = [tip[0] + D[0] * (half[0] + off), tip[1] + D[1] * (half[0] + off), tip[2] + D[2] * (half[0] + off)];
      const Z = norm(cross([0, 1, 0], D)), Y = cross(D, Z);
      gl.uniformMatrix3fv(s.u('uPadM'), false, [D[0], Y[0], Z[0], D[1], Y[1], Z[1], D[2], Y[2], Z[2]]);
      gl.uniform3fv(s.u('uPadC'), C); gl.uniform3fv(s.u('uPadH'), half); gl.uniform3fv(s.u('uPadPaint'), pad.col);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // adaptive resolution: step down only on sustained slowness, never below 60 %
  private adapt(dt: number, _cpu: number) {
    this.ft.push(dt); if (this.ft.length > 30) this.ft.shift();
    if (this.ft.length < 30) return;
    const avg = this.ft.reduce((a, b) => a + b, 0) / this.ft.length;
    if (avg > 1 / 45) { this.slowFor += dt; this.fastFor = 0; } else if (avg < 1 / 58) { this.fastFor += dt; this.slowFor = 0; } else { this.slowFor = this.fastFor = 0; }
    if (this.slowFor > 1 && this.scale > 0.75) { this.scaleCeil = this.scale; this.scale = Math.max(0.75, this.scale * 0.85); this.slowFor = 0; this.ft = []; this.resize(); }
    else if (this.fastFor > 4 && this.scale < Math.min(1, this.scaleCeil)) { this.scale = Math.min(1, this.scale * 1.08); this.fastFor = 0; this.ft = []; this.resize(); }
  }
}
