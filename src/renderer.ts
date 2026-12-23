// Directs the show: camera moves, pouring, stirring, and rolling the mix onto the wall.
import * as THREE from 'three';
import { mixPaint } from './color';
import { PaintSim, LV, type Stir } from './sim';
import { Studio, PAIL, type Layout } from './studio';
import { FLOOR, U, StreamMesh, drawLabel, makeDrips, makePaddle, makePail, makePaint, makeRoller, makeSpout, wet } from './props';

export const CAP = 12;                      // units of paint the pail takes
export const DESKTOP = 1280;                // vertical layout below, desktop from here up
type View = 'pour' | 'mix' | 'wall';
/** pos, pitch, half-height of the view (tan) and lens shift (tan) */
interface Cam { x: number; y: number; z: number; pitch: number; tan: number; sx: number; sy: number }

const LAYOUTS: Record<'vertical' | 'desktop', Layout> = {
  vertical: { can: new THREE.Vector3(0, 0, 1.75), canScale: 0.99, patch: { x: 0, y: 0.37, s: 0.78 } },
  desktop: { can: new THREE.Vector3(0.43, 0, 1.72), canScale: 1.02, patch: { x: 0.2, y: 0.17, s: 0.8 } },
};
const NOZ: [number, number][] = [[-0.42, 0.08], [-0.24, -0.2], [0, 0.16], [0.24, -0.2], [0.42, 0.08]];
const TIP = 1.72;                           // spout tip above the paint floor (sim units)
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

interface Stream { pig: number; top: number; bot: number; vTop: number; vBot: number; rate: number; released: boolean; inflight: number; mesh: StreamMesh }
interface Drop { pig: number; y: number; v: number; units: number; mesh: THREE.Mesh }

export class Renderer {
  reduced = false;
  private gl: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera();
  private studio: Studio; private sim: PaintSim; private layout: Layout = LAYOUTS.vertical;
  private can = new THREE.Group(); private pail = makePail(); private paint = makePaint(); private roller = makeRoller(); private paddle = makePaddle(); private spout = makeSpout();
  private mineMat = wet(); private drips = makeDrips(this.mineMat);
  private streamPool = [new StreamMesh(), new StreamMesh()]; private streams: Stream[] = [];
  private dropPool = Array.from({ length: 6 }, () => new THREE.Mesh(new THREE.SphereGeometry(0.0042, 20, 14), wet())); private drops: Drop[] = [];
  private pig = [0, 1, 2, 3, 4].map((i) => { const a = [0, 0, 0, 0, 0]; a[i] = 1; return new THREE.Color().setRGB(...mixPaint(a)!.lin); });
  private padStart = new THREE.Color(); private padEnd = new THREE.Color();
  private units = 0; private stir: Stir | null = null; private stirDone: (() => void) | null = null; private slide = 0; private ang = 0;
  private view: View = 'pour'; private cam: Cam | null = null;
  private lift = 0; private liftGoal = 0; private drain = 0;
  private spoutFor = 0; private spoutOut = 1; private spoutPig = 2;
  private regions: Partial<Record<'pour' | 'wall', [number, number]>> = {};
  private roll: { t: number; dur: number; done: () => void } | null = null; private leaving = 0;
  private w = 1; private h = 1; private res = 1; private last = 0; private time = 0; private idle = 0; private slow = 0; private fast = 0; private ceil = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.NoToneMapping;
    this.studio = new Studio(this.gl); this.sim = new PaintSim(this.gl);
    this.can.add(this.pail.root, this.paint.mesh, this.drips, this.paddle.group, this.spout.group, ...this.streamPool.map((s) => s.mesh), ...this.dropPool);
    this.dropPool.forEach((d) => (d.visible = false));
    this.scene.add(this.studio.group, this.can, this.roller.group);
    canvas.addEventListener('webglcontextrestored', () => location.reload());
    new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
    const loop = (now: number) => { this.tick(now); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }

  // ── public ──
  setBrand(e: HTMLImageElement, w: HTMLImageElement) { drawLabel(this.pail.label, e, w); this.idle = 0; }
  /** The color to match (linear RGB): the whole set turns to it. */
  setTarget(lin: number[], now = false) { this.goalT.setRGB(lin[0], lin[1], lin[2]); if (now) this.studio.shared.uT.value.copy(this.goalT); this.idle = 0; }
  private goalT = new THREE.Color(0.7, 0.68, 0.65);
  /** Free vertical space (css px, top and bottom) the page leaves for the scene in each view. */
  setRegions(r: Partial<Record<'pour' | 'wall', [number, number]>>) { this.regions = r; this.idle = 0; }
  setView(v: View) { this.view = v; this.idle = 0; }
  pourStart(pig: number) {
    if (this.streams.length > 1) this.land(this.streams.shift()!);
    const mesh = this.streamPool.find((m) => !this.streams.some((s) => s.mesh === m))!; mesh.mat.color.copy(this.pig[pig]); mesh.mat.emissive.copy(this.pig[pig]).multiplyScalar(0.35); // thin and side-lit: lift it to read as the pot color
    this.streams.push({ pig, top: TIP, bot: TIP, vTop: 0, vBot: 0.4, rate: 0.35, released: false, inflight: 0, mesh }); this.useSpout(pig);
  }
  pourRate(r: number) { const s = this.streams.find((x) => !x.released); if (s) { s.rate = r; this.spoutFor = 0.9; } }
  pourAdd(u: number) { const s = this.streams.find((x) => !x.released); if (s) s.inflight += u; }
  pourStop() { const s = this.streams.find((x) => !x.released); if (s) { s.released = true; s.vTop = 0.3; } }
  drop(pig: number, units: number) {
    if (this.drops.length >= 6) this.landDrop(this.drops.shift()!);
    const mesh = this.dropPool.find((m) => !this.drops.some((d) => d.mesh === m))!; (mesh.material as THREE.MeshPhysicalMaterial).color.copy(this.pig[pig]);
    this.drops.push({ pig, y: TIP - 0.03, v: 0.2, units, mesh }); this.useSpout(pig);
  }
  /** Empty the pail: the paint drains away. */
  empty() { this.flush(); this.drain = 1; this.idle = 0; }
  mix(amounts: number[], dur: number, done: () => void) {
    this.flush(); const tot = amounts.reduce((a, b) => a + b, 0), lin = mixPaint(amounts)!.lin;
    this.mineMat.color.setRGB(...lin); this.padEnd.setRGB(...lin); this.padStart.copy(this.pig[amounts.indexOf(Math.max(...amounts))]); this.paddle.wetMat.color.copy(this.padStart); // paddle picks up the mix as it happens, never reveals it early
    this.roller.nap.color.setRGB(...lin); this.studio.shared.uY.value.setRGB(...lin);
    this.stir = { t: 0, dur, om: 0, fin: amounts.map((v) => v / tot), tip: [0, 0], tipV: [0, 0], on: 0 }; this.stirDone = done; this.slide = 0; this.ang = -0.6;
    this.spoutFor = 0; this.view = 'mix'; this.idle = 0;
  }
  /** Roll the mixed color onto the wall in three strokes. */
  rollOut(dur: number, done: () => void) {
    this.view = 'wall'; this.studio.shared.uUp.value.set(-1, -1, -1); this.studio.shared.uDn.value.set(2, 2, 2); this.wetAt = [-1, -1, -1]; this.spinA = 0; this.lastY = NaN; this.studio.shared.uFade.value = 0; this.roll = { t: 0, dur, done }; this.leaving = 0;
    this.liftGoal = Math.max(0, 10.5 - this.units) * LV * U; this.idle = 0;    // the pail reads as full of the new color
  }
  /** Clear the stage for the next color. */
  next() { this.leaving = 1; this.swap = 0; this.view = 'pour'; this.idle = 0; }
  private swap = -1;

  // ── internals ──
  private useSpout(pig: number) { this.spoutPig = pig; this.spout.ring.color.copy(this.pig[pig]); this.spoutFor = 0.9; this.idle = 0; if (this.spoutOut > 0.95) this.placeSpout(1); }
  private placeSpout(k: number) { const p = this.spout.group.position, [x, z] = NOZ[this.spoutPig]; p.x += (x * U - p.x) * k; p.z += (z * U - p.z) * k; }
  private splat(pig: number, units: number, r: number) { if (units <= 0) return; this.units += units; this.sim.srcs.push({ x: NOZ[pig][0], z: NOZ[pig][1], r, w: PaintSim.peak(units, r), pig }); }
  private land(s: Stream) { this.splat(s.pig, s.inflight, 0.06); s.mesh.mesh.visible = false; }
  private landDrop(d: Drop) { this.splat(d.pig, d.units, 0.045); d.mesh.visible = false; }
  private flush() { this.streams.forEach((s) => this.land(s)); this.drops.forEach((d) => this.landDrop(d)); this.streams = []; this.drops = []; }

  private resize() {
    const r = this.canvas.getBoundingClientRect(); if (!r.width || !r.height) return; this.w = r.width; this.h = r.height;
    const l = innerWidth >= DESKTOP ? LAYOUTS.desktop : LAYOUTS.vertical;
    if (l !== this.layout || !this.cam) {
      this.layout = l; this.can.position.copy(l.can); this.can.scale.setScalar(l.canScale); this.roller.group.scale.setScalar((l.patch.s / 0.98) * 1.25);   // roller as wide as a stroke
      this.studio.relight(l); this.scene.environment = this.studio.reflect(l); this.cam = null;
    }
    let s = Math.min(devicePixelRatio || 1, 2) * this.res; const max = 3.2e6; if (this.w * this.h * s * s > max) s = Math.sqrt(max / (this.w * this.h));
    this.gl.setPixelRatio(s); this.gl.setSize(this.w, this.h, false); this.idle = 0; if (!this.cam) this.cam = this.goal(); this.applyCam();
  }

  /** Framing for the current view, worked out from the shape of the screen. */
  private goal(): Cam {
    const a = this.w / this.h, desk = this.layout === LAYOUTS.desktop, k = this.layout.canScale, c = this.layout.can;
    if (this.view === 'wall') {
      if (desk) { const tan = Math.max(0.228, 0.36 / a); return { x: 0, y: 0.77, z: 3.6, pitch: 0, tan, sx: Math.max(0, 0.36 - tan * a), sy: -0.448 + tan }; }
      const tan = Math.max(0.425, 0.155 / a), p = this.layout.patch, h = (p.s / 2) * 1.24, fb = { x: 0, y: 0.89, z: 3.6, pitch: 0, tan, sx: 0, sy: -0.014 - 0.36 * tan };
      return this.fit(fb, [...this.canPoints(), ...[[-h, -h], [h, -h], [-h, h], [h, h]].map(([x, y]) => new THREE.Vector3(p.x + x, p.y + y, 0))], this.regions.wall);
    }
    const top = PAIL.H * k, orbit = (deg: number, dist: number, y: number) => { const e = (deg * Math.PI) / 180; return { x: c.x, y: y + Math.sin(e) * dist, z: c.z + Math.cos(e) * dist, pitch: -e }; };
    if (this.view === 'mix') { const tan = desk ? 0.155 : Math.max(0.205, 0.142 / a); return { ...orbit(74, 1.25, top * 0.85), tan, sx: desk ? -0.12 : 0, sy: desk ? 0 : 0.012 }; }
    if (desk) { const tan = Math.max(0.178, 0.29 / a); return { ...orbit(36, 1.7, top), tan, sx: -0.42 * tan * a, sy: -0.066 }; }
    const tan = Math.max(0.325, 0.152 / a), fb = { ...orbit(38, 1.6, top), tan, sx: 0, sy: -0.226 + 0.46 * tan };
    return this.fit(fb, this.canPoints(), this.regions.pour);
  }
  private canPoints() {
    const c = this.layout.can, k = this.layout.canScale, out: THREE.Vector3[] = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; for (const [y, r] of [[0, PAIL.R1 + 0.004], [PAIL.H + 0.012, PAIL.R1 + 0.03]]) out.push(new THREE.Vector3(c.x + Math.cos(a) * r * k, y * k, c.z + Math.sin(a) * r * k)); }
    return out;
  }
  /** Same camera, with zoom and lens shift chosen so `pts` fill the band between `region` top and bottom. */
  private fit(cam: Cam, pts: THREE.Vector3[], region?: [number, number]): Cam {
    if (!region) return cam;
    const gap = Math.max(12, this.h * 0.016) / this.h, ft = region[0] / this.h + gap, fbm = region[1] / this.h - gap;
    if (fbm - ft < 0.12) return cam;
    const o = new THREE.Object3D(); o.position.set(cam.x, cam.y, cam.z); o.rotation.set(cam.pitch, 0, 0); o.updateMatrixWorld();
    const inv = o.matrixWorld.clone().invert(); let y0 = Infinity, y1 = -Infinity, xm = 0;
    for (const p of pts) { const q = p.clone().applyMatrix4(inv), z = -q.z; y0 = Math.min(y0, q.y / z); y1 = Math.max(y1, q.y / z); xm = Math.max(xm, Math.abs(q.x / z)); }
    let tan = (y1 - y0) / (2 * (fbm - ft)), sy = y1 - tan + 2 * tan * ft; const a = this.w / this.h;
    if (xm > tan * a * 0.9) { tan = xm / (a * 0.9); sy = (y0 + y1) / 2 - tan + tan * (ft + fbm); }   // too wide: fit the width, keep it centred in the band
    return { ...cam, tan, sx: 0, sy };
  }
  private applyCam() {
    const c = this.cam!, a = this.w / this.h, n = 0.1, f = 20; this.camera.position.set(c.x, c.y, c.z); this.camera.rotation.set(c.pitch, 0, 0);
    this.camera.projectionMatrix.makePerspective((c.sx - c.tan * a) * n, (c.sx + c.tan * a) * n, (c.sy + c.tan) * n, (c.sy - c.tan) * n, n, f); this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  private tick(now: number) {
    const raw = this.last ? (now - this.last) / 1000 : 0.016, dt = Math.min(0.05, raw); this.last = now;
    if (!this.cam || document.hidden) return;
    const busy = this.streams.length || this.drops.length || this.stir || this.roll || this.drain > 0 || this.leaving > 0 || this.swap >= 0 || this.wetAt.some((t) => t >= 0 && this.wetClock - t < 5);
    if (busy) this.idle = 0; else this.idle += dt;
    if (this.idle > 4) return;                                  // nothing moves: draw nothing
    this.time += dt; this.update(dt);
    const [A, B, C] = this.sim.textures, u = this.paint.u; u.uA.value = A; u.uB.value = B; u.uC.value = C;
    this.gl.render(this.scene, this.camera); this.adapt(raw);
  }

  private update(dt: number) {
    const surf = this.units * LV, sh = this.studio.shared;
    // camera
    const g = this.goal(), c = this.cam!, k = 1 - Math.exp(-dt * (this.reduced ? 14 : this.view === 'wall' ? 2.6 : 3.4));
    (Object.keys(g) as (keyof Cam)[]).forEach((n) => (c[n] += (g[n] - c[n]) * k)); this.applyCam();
    sh.uT.value.lerp(this.goalT, 1 - Math.exp(-dt * 5));
    // streams and drops
    for (const s of this.streams) {
      const land = surf + 0.02;
      if (s.bot > land) { s.vBot += 9 * dt; s.bot = Math.max(land, s.bot - s.vBot * dt); }
      if (s.released) { s.vTop += 9 * dt; s.top -= s.vTop * dt; }
      const down = s.bot <= land + 1e-4;
      if (down && s.inflight > 0) { const d = s.released ? s.inflight * Math.min(1, dt * 10) : Math.min(s.inflight, s.inflight * dt * 9 + s.rate * dt * 0.2); s.inflight -= d; this.splat(s.pig, d, 0.045 + 0.03 * Math.min(1, s.rate)); }
      const [x, z] = NOZ[s.pig]; s.mesh.shape(x * U, z * U, FLOOR + s.top * U, FLOOR + (s.bot - (down ? 0.03 : 0)) * U, 0.0026 + 0.0042 * clamp((s.rate - 0.35) / 0.7), down, this.time, s.released);
    }
    this.streams = this.streams.filter((s) => { if (s.released && s.top <= s.bot + 0.02) { this.land(s); return false; } return true; });
    for (const d of this.drops) { d.v += 9 * dt; d.y -= d.v * dt; const [x, z] = NOZ[d.pig]; d.mesh.visible = true; d.mesh.position.set(x * U, FLOOR + d.y * U, z * U); d.mesh.scale.set(1, 1 + d.v * 0.12, 1); }
    this.drops = this.drops.filter((d) => { if (d.y > surf + 0.02) return true; this.landDrop(d); return false; });
    // spout
    this.spoutFor -= dt; this.spoutOut += ((this.spoutFor > 0 ? 0 : 1) - this.spoutOut) * Math.min(1, dt * (this.spoutFor > 0 ? 22 : 6)); this.placeSpout(Math.min(1, dt * 26));
    this.spout.group.visible = this.spoutOut < 0.98; this.spout.group.position.y = FLOOR + TIP * U + this.spoutOut * 0.7;
    // stirring
    const m = this.stir;
    if (m) {
      m.t += dt; const q = m.t / m.dur, fastIn = this.reduced ? 0.25 : 0.7;
      const k = clamp((q - 0.12) / 0.7); this.paddle.wetMat.color.lerpColors(this.padStart, this.padEnd, k * k * (3 - 2 * k));
      this.slide = clamp(q < 0.5 ? (m.t - (this.reduced ? 0.1 : 0.55)) / fastIn : (m.dur * 0.9 - m.t) / fastIn); m.on = this.slide;
      m.om = (this.reduced ? 9 : 6) * Math.sin(Math.PI * clamp((q - 0.06) * 1.1)); this.ang += m.om * dt * 0.75;
      const rr = 0.42 + 0.08 * Math.sin(m.t * 2.3), tip: [number, number] = [Math.cos(this.ang) * rr, Math.sin(this.ang) * rr];
      m.tipV = [(tip[0] - m.tip[0]) / Math.max(dt, 1e-3), (tip[1] - m.tip[1]) / Math.max(dt, 1e-3)]; m.tip = tip;
      const D = new THREE.Vector3(0.46 + 0.08 * Math.cos(this.ang), 0.8, 0.3 + 0.08 * Math.sin(this.ang)).normalize(), Y = new THREE.Vector3(0, 1, 0).cross(D).normalize(), P = this.paddle.group;
      P.visible = this.slide > 0; P.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(D, Y, D.clone().cross(Y)));
      P.position.set(tip[0] * U, FLOOR + surf * U - 0.006, tip[1] * U).addScaledVector(D, (1 - ease(this.slide)) * 0.55);
      if (m.t >= m.dur) { this.stir = null; P.visible = false; this.sim.fillUniform(m.fin, this.units); const f = this.stirDone; this.stirDone = null; f?.(); }
    }
    this.sim.update(dt, this.stir);
    // level cheats: rise for the reveal, drain for a fresh pail
    this.lift += (this.liftGoal - this.lift) * Math.min(1, dt * 2.4); this.paint.u.uLift.value = this.lift < 2e-4 ? 0 : this.lift;
    if (this.drain > 0) { this.drain -= dt * (this.reduced ? 5 : 2.2); this.paint.u.uScale.value = ease(clamp(this.drain)); if (this.drain <= 0) { this.drain = 0; this.sim.clear(); this.units = 0; this.lift = this.liftGoal = 0; this.paint.u.uScale.value = 1; } }
    this.updateRoll(dt);
    if (this.swap >= 0) {
      const was = this.swap; this.swap = Math.min(1, this.swap + dt / (this.reduced ? 0.5 : 1.3)); const t = this.swap, D = 1.5;
      if (was < 0.5 && t >= 0.5) { this.sim.clear(); this.units = 0; this.lift = this.liftGoal = 0; this.paint.u.uLift.value = 0; this.paint.u.uScale.value = 1; this.drips.visible = false; this.drips.scale.y = 0.02; }
      const off = t < 0.5 ? -D * ease(t * 2) : D * (1 - ease((t - 0.5) * 2));
      this.can.position.x = this.layout.can.x + off; this.studio.shared.uShift.value = off;
      if (t >= 1) { this.swap = -1; this.can.position.x = this.layout.can.x; this.studio.shared.uShift.value = 0; }
    }
  }

  /** Roller choreography (box units, 0..1). Times in seconds; the whole run is ROLL_TIME. */
  private static R = { A: 0.75, U: 0.5, P: 0.08, D: 0.45, H: 0.28, lo: 0.02, hi: 0.9, xs: [0.153, 0.5, 0.847] };
  static ROLL_TIME = 0.75 + 3 * (0.5 + 0.08 + 0.45) + 2 * 0.28 + 0.35;
  private wetAt = [-1, -1, -1]; private spinA = 0; private lastY = NaN; private wetClock = 0;
  private rollPose(t: number) {
    const C = Renderer.R, col = C.U + C.P + C.D, sine = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x));
    const up = [-1, -1, -1], dn = [2, 2, 2]; let x = C.xs[0], y = C.lo, lift = 1, lean = 0, i = 0;
    if (t < C.A) { const k = 1 - (1 - t / C.A) ** 3; return { x: x + (1 - k) * 0.55, y: y - (1 - k) * 0.95, lift: 1 - k, lean: (1 - k) * 0.35, up, dn, i: -1 }; }
    let u = t - C.A; lift = 0;
    for (i = 0; i < 3; i++) {
      if (u < col) {
        if (u < C.U) { const k = sine(u / C.U); y = C.lo + (C.hi - C.lo) * k; up[i] = y; lean = -0.05; }
        else if (u < C.U + C.P) { y = C.hi + 0.012 * Math.sin(((u - C.U) / C.P) * Math.PI); up[i] = 2; }
        else { const k = sine((u - C.U - C.P) / C.D); y = C.hi - (C.hi - C.lo - 0.05) * k; up[i] = 2; dn[i] = y; lean = 0.05; }
        x = C.xs[i] + 0.01 * Math.sin(u * 7 + i * 2); break;
      }
      up[i] = 2; dn[i] = -1; u -= col;
      if (i < 2 && u < C.H) { const k = sine(u / C.H); x = C.xs[i] + (C.xs[i + 1] - C.xs[i]) * k; y = C.lo - 0.05 + 0.05 * k + 0.07 * Math.sin(Math.PI * k); lift = Math.sin(Math.PI * k); i = i + 0.5; break; }
      if (i < 2) u -= C.H; else { x = C.xs[2]; y = C.lo - 0.05; lift = clamp(u / 0.35) * 0.3; }
    }
    return { x, y, lift, lean, up, dn, i };
  }
  private updateRoll(dt: number) {
    const sh = this.studio.shared, p = this.layout.patch, R = this.roller.group, r = this.roll;
    this.wetClock += dt;
    const wet = this.wetAt.map((t0) => (t0 < 0 ? 0 : Math.exp(-(this.wetClock - t0) / 0.8)));
    sh.uWet.value.set(wet[0], wet[1], wet[2]);
    if (r) {
      r.t += dt; const sp = this.reduced ? Renderer.ROLL_TIME / r.dur : 1, q = this.rollPose(r.t * sp);
      sh.uFade.value = Math.min(1, r.t * sp / 0.5);
      sh.uUp.value.set(q.up[0], q.up[1], q.up[2]); sh.uDn.value.set(q.dn[0], q.dn[1], q.dn[2]);
      for (let c = 0; c < 3; c++) if (this.wetAt[c] < 0 && q.up[c] > -1) this.wetAt[c] = this.wetClock;
      R.visible = true;
      const wy = p.y + (q.y - 0.5) * p.s;
      R.position.set(p.x + (q.x - 0.5) * p.s, wy, q.lift * 0.09 * p.s / 0.78);
      R.rotation.set(0, 0, q.lean + 0.03 * Math.sin(r.t * 3.1));
      if (!Number.isNaN(this.lastY) && q.lift < 0.05) this.spinA -= (wy - this.lastY) / (0.034 * R.scale.x);
      this.lastY = wy; this.roller.spin.rotation.x = this.spinA;
      sh.uRol.value.set(R.position.x, R.position.y, 0.15 * R.scale.x, 1 - clamp(q.lift * 1.4));
      this.drips.visible = true; this.drips.scale.y = 0.15 + 0.85 * ease(clamp((r.t - 0.3) / 1.6));
      if (r.t >= r.dur) { this.roll = null; this.drips.scale.y = 1; sh.uUp.value.set(2, 2, 2); sh.uDn.value.set(-1, -1, -1); r.done(); }
    } else if (this.leaving > 0) {
      this.leaving = Math.max(0, this.leaving - dt * (this.reduced ? 6 : 1.8)); const e = ease(this.leaving);
      sh.uFade.value = e; sh.uRol.value.w = e; R.position.z += dt * 0.5; R.position.x += dt * 0.6; R.position.y += dt * 0.9; R.rotation.z += dt * 0.5;
      if (!this.leaving) { R.visible = false; sh.uFade.value = 0; this.wetAt = [-1, -1, -1]; }
    }
  }

  // adaptive resolution: step down only on sustained slowness, never below 70 %
  private adapt(dt: number) {
    if (dt > 0.25) return;
    if (dt > 1 / 45) { this.slow += dt; this.fast = 0; } else if (dt < 1 / 57) { this.fast += dt; this.slow = Math.max(0, this.slow - dt * 2); }
    if (this.slow > 1.2 && this.res > 0.7) { this.ceil = this.res - 0.01; this.res = Math.max(0.7, this.res * 0.85); this.slow = 0; this.resize(); }
    else if (this.fast > 6 && this.res * 1.1 <= this.ceil) { this.res = Math.min(1, this.res * 1.1); this.fast = 0; this.resize(); }
  }
}
