// The set: a wall and table in the target color, lit evenly by three softboxes.
// Lighting on the set is integrated once on the GPU (soft shadows of the pail included)
// into two small light maps, so every later frame only reads a texture.
import * as THREE from 'three';

export interface Layout {
  can: THREE.Vector3; canScale: number;            // pail position on the table (y = 0)
  patch: { x: number; y: number; s: number };       // rolled patch on the wall (z = 0)
}
export const PAIL = { R0: 0.1545, R1: 0.156, H: 0.35 };
const SKY = 0.36;
// centre, aim, size, power (W) — radiance = P / (π·A)
const LIGHTS = [
  { c: [-2.7, 2.37, 3.0], t: [0.2, 0.07, 0.3], s: [1.1, 1.5], p: 118, col: [1, 0.975, 0.94] },
  { c: [2.6, 0.87, 3.2], t: [0.4, 0.17, 1.2], s: [0.5, 2.2], p: 16, col: [0.94, 0.97, 1] },
  { c: [0, 3.07, 2.4], t: [0, 0.07, 1.2], s: [3, 1.2], p: 22, col: [1, 1, 1] },
];
const FRAMES = LIGHTS.map((l) => {
  const c = new THREE.Vector3(...l.c as [number, number, number]);
  const n = new THREE.Vector3(...l.t as [number, number, number]).sub(c).normalize();
  const u = new THREE.Vector3(0, 1, 0).cross(n).normalize(), v = n.clone().cross(u);
  const L = l.p / (Math.PI * l.s[0] * l.s[1]);
  return { c, n, u: u.multiplyScalar(l.s[0] / 2), v: v.multiplyScalar(l.s[1] / 2), L: new THREE.Vector3(...l.col as [number, number, number]).multiplyScalar(L), area: l.s[0] * l.s[1] };
});

const QVS = `varying vec2 vQ; void main(){ vQ = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const BAKE = `
varying vec2 vQ;
uniform vec4 uRect; uniform bool uWall; uniform vec3 uCan; uniform vec3 uDim; // R0, R1, H
uniform vec3 uLc[3], uLn[3], uLu[3], uLv[3], uLL[3]; uniform float uLa[3];
bool hitCan(vec3 o, vec3 d, float tm){
  o -= uCan; float k = (uDim.y - uDim.x) / uDim.z, r = uDim.x + k * o.y;
  float A = dot(d.xz, d.xz) - k * k * d.y * d.y, B = dot(o.xz, d.xz) - k * d.y * r, C = dot(o.xz, o.xz) - r * r, h = B * B - A * C;
  if(h > 0.){ h = sqrt(h); float t = (-B - h) / A, y = o.y + d.y * t; if(t > 1e-3 && t < tm && y > 0. && y < uDim.z) return true;
    t = (-B + h) / A; y = o.y + d.y * t; if(t > 1e-3 && t < tm && y > 0. && y < uDim.z) return true; }
  return false;
}
void main(){
  vec2 q = mix(uRect.xy, uRect.zw, vQ);
  vec3 p = uWall ? vec3(q.x, q.y, 0.) : vec3(q.x, 0., q.y), n = uWall ? vec3(0, 0, 1) : vec3(0, 1, 0);
  p += n * 1e-3; vec3 E = vec3(0); float bounce = 0.;
  for(int l = 0; l < 3; l++){
    int m = l == 0 ? 14 : 6; vec3 e = vec3(0);
    for(int i = 0; i < m; i++) for(int j = 0; j < m; j++){
      vec2 s = (vec2(i, j) + .5) / float(m) * 2. - 1.;
      vec3 d = uLc[l] + uLu[l] * s.x + uLv[l] * s.y - p; float D = length(d); d /= D;
      float g = max(dot(d, n), 0.) * max(-dot(d, uLn[l]), 0.) / (D * D);
      // the table's back edge blocks light travelling to the wall below it
      if(g > 0. && uWall && p.y < 0. && d.z > 0.){ float t = .95 / d.z; if(t < D && p.y + d.y * t < 0.) g = 0.; }
      if(g > 0. && !hitCan(p, d, D)) e += g;
    }
    E += e * uLL[l] * uLa[l] / float(m * m) / 3.14159;
  }
  const int S = 96; float sky = 0.; vec3 can = vec3(0);
  for(int i = 0; i < S; i++){
    float u = (float(i) + .5) / float(S), a = float(i) * 2.399963, r = sqrt(u);
    vec3 d = vec3(cos(a) * r, sin(a) * r, sqrt(1. - u)); if(!uWall) d = d.xzy;
    if(hitCan(p, d, 1e3)) can += vec3(.45, .2, .02);
    else if(uWall ? (d.y < 0. && p.z + d.z * (-p.y / d.y) > .95) || (p.y < 0. && p.y + d.y * .95 / max(d.z, 1e-3) < 0.) : d.z < 0.) bounce += 1.;
    else sky += 1.;
  }
  gl_FragColor = vec4(E + (sky * ${SKY.toFixed(2)} + can * .4) / float(S), bounce / float(S));
}`;

// Patch: three overlapping roller strokes with dry, ragged ends (one per channel).
const STROKES = `
varying vec2 vQ;
float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h1(i), h1(i + 1.), f) * 2. - 1.; }
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.), f.x), f.y); }
float stroke(vec2 q, float x0, float b, float t, float s){
  float l = x0 + .003 * n1(q.y * 9. + s) + .0012 * n1(q.y * 90. + s), r = x0 + .32 + .003 * n1(q.y * 8. + s * 3.) + .0012 * n1(q.y * 80. + s * 5.);
  t += .005 * n1(q.x * 30. + s) + .004 * n1(q.x * 170. + s); b += .005 * n1(q.x * 28. + s * 2.) + .004 * n1(q.x * 160. + s * 7.);
  float e = .0012, m = smoothstep(l - e, l + e, q.x) * smoothstep(r + e, r - e, q.x) * smoothstep(b - e, b + e, q.y) * smoothstep(t + e, t - e, q.y);
  float d = clamp(min(q.y - b, t - q.y) / .045, 0., 1.), k = n2(vec2(q.x * 420., q.y * 42.) + s) * .6 + n2(vec2(q.x * 190., q.y * 20.) + s) * .4;
  return m * smoothstep(-.08, .08, d + k - .62);
}
// sheet coordinates: the white box spans .097–.903; every stroke's solid body covers it, the dry ends fall outside
void main(){ gl_FragColor = vec4(stroke(vQ, .06, .02, .96, 3.), stroke(vQ, .34, .045, .985, 17.), stroke(vQ, .62, .01, .95, 41.), 1.); }`;

const NOISE = `
float hh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + 1.), f.x), f.y); }`;
const SETVS = `varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const SETFS = `
varying vec3 vP;
uniform sampler2D uL, uM; uniform vec4 uRect; uniform vec3 uT, uY, uUp, uDn, uWet; uniform vec4 uPatch, uRol; uniform float uGain, uFade, uShift; uniform bool uWall;
${NOISE}
void main(){
  vec2 q = uWall ? vP.xy : vP.xz;
  vec4 L = texture2D(uL, (q - vec2(uWall ? 0. : uShift, 0.) - uRect.xy) / (uRect.zw - uRect.xy));
  float wet = 0.; vec3 alb = uT; float tex = (vn(q * 420.) - .5) * .022 + (vn(q * 23.) - .5) * .012;
  if(uWall && uFade > 0.){
    vec2 g = abs(q - uPatch.xy) - uPatch.z * .5; alb = mix(alb, vec3(.95, .945, .93), smoothstep(0., -.003, max(g.x, g.y)) * uFade);   // white stays strictly inside the box
    vec2 k = (q - uPatch.xy) / uPatch.z + .5, ks = (k + .12) / 1.24;   // box → stroke sheet
    if(ks.x > 0. && ks.x < 1. && ks.y > 0. && ks.y < 1.){
      vec3 m = texture2D(uM, ks).rgb; float e = .018;
      // each column is rolled twice: up first, leaving a thin streaky coat, then down, covering it fully
      vec2 sq = vec2(ks.x * 230., ks.y * 15.);
      vec3 thin = mix(vec3(.72), vec3(1), smoothstep(.2, .45, vec3(vn(sq + 3.), vn(sq + 17.), vn(sq + 41.))));
      vec3 cov = m * max(smoothstep(e, -e, k.y - uUp) * thin, smoothstep(-e, e, k.y - uDn)) * uFade;
      float c = max(cov.r, max(cov.g, cov.b));
      alb = mix(alb, uY, c);
      // roller texture: fine stipple from the nap, faint streaks along the stroke
      tex += c * ((vn(ks * 1100.) - .5) * .045 + (vn(vec2(ks.x * 340., ks.y * 8.)) - .5) * .024);
      wet = max(cov.r * uWet.x, max(cov.g * uWet.y, cov.b * uWet.z)) * (vn(vec2(ks.x * 160., ks.y * 5.)) - .35);
    }
  }
  vec3 E = L.rgb * uGain + L.a * .5;
  // seamless backdrop: light evens out where wall and table meet, so the room reads as one tone
  E = mix(E, vec3(1), max(uWall ? .8 : .5, uWall ? smoothstep(1.1, .1, q.y) : smoothstep(1.75, 1.0, q.y)));
  E = min(E, vec3(1));                       // never brighter than the target itself
  { vec2 g = abs(q - uPatch.xy) - .45; if(uWall) E = mix(E, vec3(1), smoothstep(.25, 0., max(g.x, g.y))); } // true color where the two are compared
  if(uWall && uRol.w > 0.){ // the roller's own soft shadow
    vec2 d = abs(q - uRol.xy - vec2(.035, -.04)) - vec2(uRol.z, .022); float s = length(max(d, 0.)) + min(max(d.x, d.y), 0.);
    E *= 1. - uRol.w * .34 * smoothstep(.055, -.02, s);
  }
  vec3 col = alb * E * (1. + tex) + wet * .07;   // fresh paint glistens, then dries
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hh(gl_FragCoord.xy * .713) - .5) / 255.;
}`;

export class Studio {
  group = new THREE.Group();
  env: THREE.Texture | null = null;
  readonly shared = { uT: { value: new THREE.Color(0.7, 0.68, 0.65) }, uY: { value: new THREE.Color() }, uUp: { value: new THREE.Vector3(-1, -1, -1) }, uDn: { value: new THREE.Vector3(2, 2, 2) }, uWet: { value: new THREE.Vector3() }, uRol: { value: new THREE.Vector4(0, 0, 0, 0) }, uFade: { value: 0 }, uPatch: { value: new THREE.Vector4() }, uGain: { value: 1.05 }, uShift: { value: 0 }, uM: { value: null as THREE.Texture | null } };
  private wall: THREE.ShaderMaterial; private table: THREE.ShaderMaterial;
  private rtW: THREE.WebGLRenderTarget; private rtT: THREE.WebGLRenderTarget; private envRT: THREE.WebGLRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator; private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private gl: THREE.WebGLRenderer) {
    const o = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.rtW = new THREE.WebGLRenderTarget(224, 224, o); this.rtT = new THREE.WebGLRenderTarget(512, 512, o);
    const mk = (rt: THREE.WebGLRenderTarget, isWall: boolean) => new THREE.ShaderMaterial({ vertexShader: SETVS, fragmentShader: SETFS, uniforms: { ...this.shared, uL: { value: rt.texture }, uRect: { value: new THREE.Vector4() }, uWall: { value: isWall } } });
    this.wall = mk(this.rtW, true); this.table = mk(this.rtT, false);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), this.wall); w.position.set(0, 1, 0);
    const t = new THREE.Mesh(new THREE.PlaneGeometry(16, 6).rotateX(-Math.PI / 2), this.table); t.position.set(0, 0, 0.95 + 3);
    this.group.add(w, t);
    const mrt = new THREE.WebGLRenderTarget(1280, 1280, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    mrt.texture.anisotropy = 4; this.quad(STROKES, {}, mrt); this.shared.uM.value = mrt.texture;
    this.pmrem = new THREE.PMREMGenerator(gl);
  }
  private quad(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, rt: THREE.WebGLRenderTarget) {
    const m = new THREE.ShaderMaterial({ vertexShader: QVS, fragmentShader, uniforms, depthTest: false }), g = new THREE.PlaneGeometry(2, 2), s = new THREE.Scene();
    s.add(new THREE.Mesh(g, m)); this.gl.setRenderTarget(rt); this.gl.render(s, this.cam); this.gl.setRenderTarget(null); m.dispose(); g.dispose();
  }
  /** Re-light the set for a layout (only when switching between vertical and desktop). */
  relight(l: Layout) {
    const u = (rect: THREE.Vector4, isWall: boolean) => ({
      uRect: { value: rect }, uWall: { value: isWall }, uCan: { value: l.can }, uDim: { value: new THREE.Vector3(PAIL.R0, PAIL.R1, PAIL.H).multiplyScalar(l.canScale) },
      uLc: { value: FRAMES.map((f) => f.c) }, uLn: { value: FRAMES.map((f) => f.n) }, uLu: { value: FRAMES.map((f) => f.u) }, uLv: { value: FRAMES.map((f) => f.v) }, uLL: { value: FRAMES.map((f) => f.L) }, uLa: { value: FRAMES.map((f) => f.area) },
    });
    const rw = this.wall.uniforms.uRect.value.set(-2.6, -1.2, 2.6, 2.2), rt = this.table.uniforms.uRect.value.set(l.can.x - 0.9, 0.95, l.can.x + 1.5, 3.35);
    this.quad(BAKE, u(rw, true), this.rtW); this.quad(BAKE, u(rt, false), this.rtT);
    this.shared.uPatch.value.set(l.patch.x, l.patch.y, l.patch.s, 0);
  }
  /** What shiny things on the set reflect: the softboxes and the colored room. */
  reflect(l: Layout) {
    const s = new THREE.Scene(), at = l.can.clone().add(new THREE.Vector3(0, 0.3, 0));
    const T = new THREE.Color(0.43, 0.42, 0.4); // neutral, so the brand colors on the can stay true on any wall

    s.background = new THREE.Color(SKY, SKY * 0.985, SKY * 0.97);
    const g = new THREE.Group(); g.position.copy(at).negate(); s.add(g);
    const add = (geo: THREE.BufferGeometry, col: THREE.Color, f: (m: THREE.Mesh) => void) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); f(m); g.add(m); };
    add(new THREE.PlaneGeometry(12, 6), T.clone().multiplyScalar(0.8), (m) => m.position.set(0, 1, 0));
    add(new THREE.PlaneGeometry(12, 5), T.clone().multiplyScalar(0.75), (m) => { m.rotation.x = -Math.PI / 2; m.position.set(0, 0, 3.4); });
    FRAMES.forEach((f) => add(new THREE.PlaneGeometry(f.u.length() * 2, f.v.length() * 2), new THREE.Color(f.L.x, f.L.y, f.L.z), (m) => { m.position.copy(f.c); m.lookAt(f.c.clone().add(f.n)); }));
    const rt = this.pmrem.fromScene(s, 0, 0.05, 30); this.envRT?.dispose(); this.envRT = rt; this.env = rt.texture;
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    return this.env;
  }
}
