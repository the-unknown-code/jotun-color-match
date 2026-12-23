// Everything standing on the set: pail, live paint surface, drips, roller, paddle, spout.
import * as THREE from 'three';
import { PIG, SPEC_W } from './color';
import { PAIL } from './studio';
import { N, RI } from './sim';

const { R0, R1, H } = PAIL;
export const INNER = R1 - 0.0095;          // inner radius (m)
export const U = INNER / RI;               // metres per sim unit
export const FLOOR = H - 0.1;                 // height of the bottom the paint lies on (m, pail space)
const rad = (y: number) => R0 + ((R1 - R0) * y) / H;

const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.82, 0.83, 0.85), metalness: 1, roughness: 0.2 });
const gold = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.6, 0.29), metalness: 1, roughness: 0.27 });
const navy = new THREE.MeshPhysicalMaterial({ color: '#0b2a55', roughness: 0.35, clearcoat: 0.5 });
// Liquid paint: a small, crisp sheen only, so its true color reads (strong reflections turned thin streams grey)
export const wet = () => new THREE.MeshPhysicalMaterial({ roughness: 0.2, envMapIntensity: 0.15, specularIntensity: 0.35 });

/** Surface of revolution; u = .5 faces the camera (+z). `shade` darkens vertices (contact, depth). */
function lathe(prof: [number, number][], seg: number, v?: (y: number) => number, shade?: (r: number, y: number, i: number) => number) {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg, Math.PI), p = g.attributes.position, uv = g.attributes.uv;
  if (v) for (let i = 0; i < p.count; i++) uv.setY(i, v(p.getY(i)));
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(shade ? shade(Math.hypot(p.getX(i), p.getZ(i)), p.getY(i), i % prof.length) : 1, i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}
function tube(pts: [number, number, number][], r: number | ((t: number) => number), m: THREE.Material, seg = 48, rs = 12) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const g = new THREE.TubeGeometry(c, seg, 1, rs, false), p = g.attributes.position, a = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) { c.getPointAt(i / seg, q); const k = typeof r === 'number' ? r : r(i / seg);
    for (let j = 0; j <= rs; j++) { const n = i * (rs + 1) + j; a.fromBufferAttribute(p, n).sub(q).multiplyScalar(k).add(q); p.setXYZ(n, a.x, a.y, a.z); } }
  g.computeVertexNormals(); return new THREE.Mesh(g, m);
}

const LW = 4096, LH = 1460;
export function makePail() {
  const root = new THREE.Group();
  const cv = document.createElement('canvas'); cv.width = LW; cv.height = LH; // sized before upload: GPU texture storage is fixed
  const label = new THREE.CanvasTexture(cv); label.colorSpace = THREE.SRGBColorSpace; label.anisotropy = 8;
  const top = H - 0.012, prof: [number, number][] = [];
  for (let i = 0; i <= 24; i++) { const y = 0.004 + ((top - 0.002) * i) / 24; prof.push([rad(y), y]); }
  const body = new THREE.Mesh(lathe(prof, 128, (y) => y / H, (_r, y) => 0.6 + 0.4 * Math.min(1, y / 0.045)), new THREE.MeshPhysicalMaterial({ map: label, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, vertexColors: true, envMapIntensity: 1.1 }));
  // rolled gold seams, top and foot
  const seam = (y0: number, h: number, r: number, out: number) => { const q: [number, number][] = []; for (let d = -90; d <= 180; d += 15) { const a = (d * Math.PI) / 180, c = Math.cos(a); q.push([r + out * (c > 0 ? c ** 0.6 : c), y0 + h * (0.5 + 0.5 * Math.sin(a))]); } return q; };
  const rim = seam(top - 0.003, 0.013, R1, 0.0048), foot = seam(0, 0.009, R0 - 0.001, 0.0042);
  const inside: [number, number][] = [[R1 - 0.006, top + 0.002]];
  for (let i = 0; i <= 12; i++) inside.push([INNER, top - ((top - FLOOR) * i) / 12]);
  for (let i = 1; i <= 16; i++) inside.push([INNER * (1 - i / 16) + 1e-4, FLOOR]);
  const sm = steel.clone(); sm.vertexColors = true; sm.side = THREE.DoubleSide; sm.roughness = 0.3;
  const depth = (r: number, y: number) => 0.42 + 0.58 * Math.max(0, (y - FLOOR) / (top - FLOOR)) ** 0.8 + (y < FLOOR + 1e-3 ? 0.3 * Math.max(0, 1 - (r / INNER) ** 3) : 0);
  root.add(body, new THREE.Mesh(lathe(rim, 128), gold), new THREE.Mesh(lathe(foot, 128), gold), new THREE.Mesh(lathe(inside, 96, undefined, depth), sm));
  // wire bail hanging down behind the tin, bowed out at the sides, on two pressed lugs
  const ey = H - 0.052, hp: [number, number, number][] = [];
  for (let i = 0; i <= 18; i++) { const a = (Math.PI * i) / 18, n = Math.sin(a); hp.push([-(R1 + 0.017) * Math.cos(a) * (1 + 0.15 * Math.abs(Math.sin(2 * a))), ey - 0.15 * n, -(R1 + 0.034) * n * n]); }
  root.add(tube(hp, 0.0026, steel, 90, 8));
  const lug = new THREE.LatheGeometry([[0.0001, 0.012], [0.006, 0.0115], [0.0085, 0.008], [0.011, 0.0065], [0.0155, 0.0075], [0.0175, 0.005], [0.018, -0.004]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const ls = steel.clone(); ls.side = THREE.DoubleSide;
  for (const s of [-1, 1]) { const e = new THREE.Mesh(lug, ls); e.rotation.z = (-s * Math.PI) / 2; e.position.set(s * R1, ey, 0); root.add(e); }
  return { root, label };
}

export function drawLabel(tex: THREE.CanvasTexture, emblem: HTMLImageElement, word: HTMLImageElement) {
  const W = LW, Hh = LH, c = tex.image as HTMLCanvasElement, x = c.getContext('2d')!;
  x.fillStyle = '#ffac00'; x.fillRect(0, 0, W, Hh); x.fillStyle = '#e0141d'; x.fillRect(0, 0, W, Hh * 0.265);
  x.imageSmoothingQuality = 'high';
  x.strokeStyle = '#fff'; x.lineWidth = 7; x.strokeRect(W / 2 - 462, Hh * 0.125, 924, Hh * 0.825);   // thin white frame across both bands
  const ew = 650, eh = (ew * emblem.height) / emblem.width, ww = 800;
  x.drawImage(emblem, W / 2 - ew / 2, Hh * 0.292, ew, eh); x.drawImage(word, W / 2 - ww / 2, Hh * 0.762, ww, (ww * word.height) / word.width);
  tex.needsUpdate = true;
}

/** The live paint: a disc displaced by the simulated height, colored by spectral mixing per pixel. */
export function makePaint() {
  const RINGS = 72, SEG = 128, pos: number[] = [0, 0, 0], idx: number[] = [];
  for (let i = 1; i <= RINGS; i++) for (let j = 0; j < SEG; j++) { const r = (i / RINGS) ** 0.85, a = (j / SEG) * Math.PI * 2; pos.push(Math.sin(a) * r, 0, Math.cos(a) * r); }
  for (let j = 0; j < SEG; j++) idx.push(0, 1 + j, 1 + ((j + 1) % SEG));
  for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < SEG; j++) { const a = 1 + i * SEG + j, b = 1 + i * SEG + ((j + 1) % SEG); idx.push(a, a + SEG, b, b, a + SEG, b + SEG); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx);
  const u = { uA: { value: null as THREE.Texture | null }, uB: { value: null as THREE.Texture | null }, uC: { value: null as THREE.Texture | null }, uLift: { value: 0 }, uScale: { value: 1 },
    uKS: { value: new Float32Array(PIG.flatMap((p) => p.KS)) }, uSW: { value: new Float32Array(SPEC_W) }, uStr: { value: new Float32Array(PIG.map((p) => p.str)) } };
  const m = wet(); m.transparent = true; m.roughness = 0.16; m.envMapIntensity = 0.03; m.clearcoat = 0; m.specularIntensity = 0.2; // low, crisp sheen: the can shows the same color as the wall
  const HGT = `uniform sampler2D uA, uB; uniform float uLift, uScale; varying vec2 vS;
    vec2 su(vec2 p){ float r = length(p), k = ${(1 - 3 / N).toFixed(5)}; if(r > k) p *= k / r; return p * .5 + .5; }
    float ht(vec2 p){ vec2 q = su(p); vec4 a = texture2D(uA, q); return a.x + a.y + a.z + a.w + texture2D(uB, q).x; }`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + HGT)
      .replace('#include <begin_vertex>', `vS = position.xz; vec3 transformed = vec3(position.x * ${INNER.toFixed(5)}, ht(vS) * uScale * ${U.toFixed(5)} + uLift, position.z * ${INNER.toFixed(5)});`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HGT + `
      uniform sampler2D uC; uniform float uKS[80], uStr[5]; uniform vec3 uSW[16];
      vec3 km(vec4 a, float b){
        vec4 w = a * vec4(uStr[0], uStr[1], uStr[2], uStr[3]); float v = b * uStr[4], W = w.x + w.y + w.z + w.w + v; if(W < 1e-8) return vec3(.5); w /= W; v /= W;
        vec3 c = vec3(0); for(int k = 0; k < 16; k++){ float s = w.x * uKS[k] + w.y * uKS[16 + k] + w.z * uKS[32 + k] + w.w * uKS[48 + k] + v * uKS[64 + k]; c += (1. + s - sqrt(s * s + 2. * s)) * uSW[k]; }
        return clamp(mat3(3.2406, -.9689, .0557, -1.5372, 1.8758, -.204, -.4986, .0415, 1.057) * c, 0., 1.); }`)
      .replace('#include <map_fragment>', `float hC = ht(vS); vec2 qC = su(vS); diffuseColor.rgb = km(texture2D(uC, qC), texture2D(uB, qC).y);
        diffuseColor.a = uLift > .0005 ? 1. : smoothstep(.0012, .0055, hC * uScale);`)
      .replace('#include <normal_fragment_begin>', `float eH = ${(2 / N).toFixed(5)};
        vec2 gH = vec2(ht(vS + vec2(eH, 0.)) - ht(vS - vec2(eH, 0.)), ht(vS + vec2(0., eH)) - ht(vS - vec2(0., eH))) * uScale / (2. * eH * ${RI.toFixed(2)});
        float rm = length(vS); gH += vS / max(rm, .001) * smoothstep(.95, 1., rm) * .9; // meniscus against the wall
        vec3 normal = normalize((viewMatrix * vec4(normalize(vec3(-gH.x, 1., -gH.y)), 0.)).xyz); vec3 nonPerturbedNormal = normal;`);
  };
  const mesh = new THREE.Mesh(g, m); mesh.position.y = FLOOR; mesh.frustumCulled = false;
  return { mesh, u };
}

export function makeDrips(m: THREE.Material) {
  const g = new THREE.Group(), top = H - 0.004;
  for (const [ang, len, r] of [[-38, 0.105, 0.0062], [-30, 0.058, 0.0075], [-22, 0.078, 0.005]]) {
    const a = (ang * Math.PI) / 180, q = (rr: number, y: number): [number, number, number] => [rr * Math.sin(a), y - top, rr * Math.cos(a)];
    const pts = [q(R1 - 0.011, top - 0.016), q(R1 - 0.0075, top - 0.002), q(R1 + 0.001, top + 0.0032), q(R1 + 0.0085, top - 0.003), q(R1 + 0.0062, top - 0.02), q(rad(H - len * 0.6) + 0.003, top - len * 0.6), q(rad(H - len) + 0.003, top - len)];
    const bulb = (t: number) => r * (t < 0.3 ? 1.5 - t : t < 0.8 ? 1.2 - 0.7 * (t - 0.3) : 0.85 + 0.45 * Math.sin(((t - 0.8) / 0.2) * Math.PI * 0.5)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.93) / 0.07) ** 2));
    g.add(tube(pts, bulb, m, 90, 16));
  }
  g.position.y = top; g.visible = false; return g;
}

export function makeRoller() {
  const g = new THREE.Group(), hw = 0.15, r = 0.034;
  const nap = new THREE.MeshPhysicalMaterial({ roughness: 0.75, sheen: 0.3, sheenRoughness: 0.6 });
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!, d = x.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 90 + Math.random() * 165; d.data[i + 3] = 255; } x.putImageData(d, 0, 0);
  const b = new THREE.CanvasTexture(c); b.wrapS = b.wrapT = THREE.RepeatWrapping; b.repeat.set(2, 3); nap.bumpMap = b; nap.bumpScale = 1.2;
  const spin = new THREE.Group(); spin.position.z = r;
  const pr = [[0.0001, -hw], [r - 0.008, -hw], [r - 0.002, -hw + 0.003], [r, -hw + 0.01], [r, hw - 0.01], [r - 0.002, hw - 0.003], [r - 0.008, hw], [0.0001, hw]].map(([a, y]) => new THREE.Vector2(a, y));
  spin.add(new THREE.Mesh(new THREE.LatheGeometry(pr, 48).rotateZ(-Math.PI / 2), nap), new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, 2 * hw + 0.008, 32).rotateZ(Math.PI / 2), navy));
  g.add(spin, tube([[hw, 0, r], [hw + 0.03, 0, r], [hw + 0.036, -0.025, r + 0.02], [hw + 0.03, -0.1, r + 0.07], [0.05, -0.13, r + 0.11], [0.02, -0.17, r + 0.13], [0.02, -0.26, r + 0.16]], 0.0042, steel, 90),
    tube([[0.02, -0.24, r + 0.155], [0.02, -0.31, r + 0.18], [0.02, -0.39, r + 0.205]], (t) => 0.0155 * Math.min(1, Math.sqrt(Math.min(t, 1 - t) * 14 + 0.02)), navy, 40, 20));
  g.visible = false; return { group: g, spin, nap };
}

export function makePaddle() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d')!;
  x.fillStyle = '#d9b88a'; x.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 70; i++) { x.strokeStyle = `rgba(${120 + Math.random() * 40},${80 + Math.random() * 30},45,${0.05 + Math.random() * 0.16})`; x.lineWidth = 0.6 + Math.random() * 1.8; const y = Math.random() * 64; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(170, y + Math.random() * 8 - 4, 340, y + Math.random() * 8 - 4, 512, y + Math.random() * 6 - 3); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const L = 0.62, sh = new THREE.Shape(), w = 0.0125; sh.moveTo(0.008, -w); sh.lineTo(L, -w); sh.lineTo(L, w); sh.lineTo(0.008, w); sh.quadraticCurveTo(-0.004, 0, 0.008, -w);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 2 }); g.translate(0, 0, -0.002);
  const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / L, p.getY(i) / (2 * w) + 0.5);
  const wood = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
  const wetEnd = new THREE.Mesh(g.clone().scale(0.085, 1.08, 1.5), wet());
  const o = new THREE.Group(); o.add(wood, wetEnd); o.visible = false; return { group: o, wetMat: wetEnd.material as THREE.MeshPhysicalMaterial };
}

export function makeSpout() {
  const g = new THREE.Group(), r = 0.0095, ring = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1 });
  const pr = [[0.0045, 0], [0.0055, -0.0005], [0.0062, 0.001], [0.0062, 0.02], [r, 0.03], [r, 1.6]].map(([a, y]) => new THREE.Vector2(a, y));
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.0022, r + 0.0022, 0.03, 32), ring); collar.position.y = 0.055;
  const m = steel.clone(); m.side = THREE.DoubleSide; g.add(new THREE.Mesh(new THREE.LatheGeometry(pr, 32), m), collar); g.visible = false; return { group: g, ring };
}

/** A falling stream, rebuilt each frame: narrows as it accelerates, sways, flares where it lands. */
export class StreamMesh {
  static R = 14; static S = 28;
  mesh: THREE.Mesh; mat = wet(); private p: THREE.BufferAttribute;
  constructor() {
    const { R, S } = StreamMesh, g = new THREE.BufferGeometry(), nor = new Float32Array((S + 1) * R * 3), idx: number[] = [];
    for (let i = 0; i <= S; i++) for (let j = 0; j < R; j++) { const a = (j / R) * Math.PI * 2; nor.set([Math.sin(a), 0, Math.cos(a)], (i * R + j) * 3); if (i < S) { const k = i * R + j, q = i * R + ((j + 1) % R); idx.push(k, q, k + R, q, q + R, k + R); } }
    this.p = new THREE.BufferAttribute(new Float32Array(nor.length), 3); this.p.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.p); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, this.mat); this.mat.side = THREE.DoubleSide; this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  shape(x: number, z: number, top: number, bot: number, r: number, landed: boolean, t: number, cut: boolean) {
    const { R, S } = StreamMesh, a = this.p.array as Float32Array;
    for (let i = 0; i <= S; i++) {
      const k = i / S, y = top + (bot - top) * k, d = Math.max(0, top - y);
      let rr = r / Math.sqrt(1 + d * 9);
      if (landed) rr *= 1 + 1.6 * Math.max(0, (k - 0.93) / 0.07) ** 2; else rr *= Math.sqrt(Math.max(0, 1 - Math.max(0, (k - 0.94) / 0.06) ** 2)) * (1 + 0.5 * Math.max(0, (k - 0.8) / 0.2));
      if (cut) rr *= Math.min(1, k * 5 + 0.02);
      const s = 0.0016 * k * k, ox = x + s * Math.sin(t * 9 + k * 7), oz = z + s * Math.cos(t * 7.3 + k * 6);
      for (let j = 0; j < R; j++) { const q = (j / R) * Math.PI * 2; a.set([ox + Math.sin(q) * rr, y, oz + Math.cos(q) * rr], (i * R + j) * 3); }
    }
    this.p.needsUpdate = true; this.mesh.visible = true;
  }
}
