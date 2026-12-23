// Paint simulation: thin-film flow + stirring on a 128² grid, run on the GPU.
// Works in "sim units": the tin's inner radius is RI, heights use the same unit.
import * as THREE from 'three';
import { FS_FLOW, FS_ADVECT, FS_FILL } from './shaders';

export const RI = 0.94, N = 128;
export const LV = 0.036;              // mean level per unit of paint (1 unit = 10 ml)
const SUB = 10, STEP = 1 / 60;
const VS = `in vec3 position; void main(){ gl_Position = vec4(position.xy, 0., 1.); }`;

export interface Src { x: number; z: number; r: number; w: number; pig: number }
export interface Stir { t: number; dur: number; om: number; fin: number[]; tip: [number, number]; tipV: [number, number]; on: number }

export class PaintSim {
  private rt: THREE.WebGLRenderTarget[] = [];
  private cur = 0; private acc = 0;
  private quad: THREE.Mesh; private scene = new THREE.Scene(); private cam = new THREE.Camera();
  private flow: THREE.RawShaderMaterial; private adv: THREE.RawShaderMaterial; private fill: THREE.RawShaderMaterial;
  srcs: Src[] = [];

  constructor(private gl: THREE.WebGLRenderer) {
    const type = gl.extensions.has('OES_texture_float_linear') ? THREE.FloatType : THREE.HalfFloatType;
    for (let i = 0; i < 2; i++) this.rt.push(new THREE.WebGLRenderTarget(N, N, { count: 3, type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }));
    const mk = (fragmentShader: string, u: Record<string, unknown>) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false,
      uniforms: Object.fromEntries(Object.entries({ uA: null, uB: null, uC: null, uN: N, ...u }).map(([k, value]) => [k, { value }])),
    });
    this.flow = mk(FS_FLOW, { uK: 4e4 / (60 * SUB), uK1: 14 / (60 * SUB), uMix: 0, uFinW: 0, uFinA: new THREE.Vector4(), uFinB: 0, uNS: 0, uS: new Float32Array(16), uSP: new Float32Array(4) });
    this.adv = mk(FS_ADVECT, { uDt: STEP, uOm: 0, uT: 0, uTip: new THREE.Vector2(), uTipV: new THREE.Vector2() });
    this.fill = mk(FS_FILL, { uCA: new THREE.Vector4(), uCB: 0, uLvl: 0 });
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), this.flow);
    this.quad.frustumCulled = false; this.scene.add(this.quad);
    this.clear();
  }
  get textures() { return this.rt[this.cur].textures; }

  private pass(m: THREE.RawShaderMaterial) {
    const [a, b, c] = this.rt[this.cur].textures;
    m.uniforms.uA.value = a; m.uniforms.uB.value = b; m.uniforms.uC.value = c;
    this.quad.material = m;
    this.gl.setRenderTarget(this.rt[1 - this.cur]); this.gl.render(this.scene, this.cam);
    this.cur = 1 - this.cur;
  }
  /** Peak height of a gaussian splat that adds `units` of paint. */
  static peak(units: number, r: number) { return (units * LV * RI * RI) / (2 * r * r); }

  fillUniform(frac: number[], units: number) {
    const u = this.fill.uniforms; u.uCA.value.set(frac[0], frac[1], frac[2], frac[3]); u.uCB.value = frac[4]; u.uLvl.value = units * LV;
    this.pass(this.fill); this.pass(this.fill); this.gl.setRenderTarget(null);
  }
  clear() { this.srcs = []; this.fillUniform([0, 0, 0, 0, 0], 0); }

  /** Fixed 60 Hz steps, whatever the display's refresh rate. */
  update(dt: number, stir: Stir | null) {
    this.acc += dt; let n = 0;
    while (this.acc >= STEP && n < 3) { this.step(stir); this.acc -= STEP; n++; }
    if (this.acc > STEP) this.acc = 0;
    if (n) this.gl.setRenderTarget(null);
  }
  private step(m: Stir | null) {
    if (m) {
      const u = this.adv.uniforms; u.uOm.value = m.om * 0.75; u.uT.value = m.t;
      u.uTip.value.set(...m.tip); u.uTipV.value.set(m.tipV[0] * m.on, m.tipV[1] * m.on);
      this.pass(this.adv);
    }
    const f = this.flow.uniforms; let mix = 0.00004, fin = 0;
    if (m) {
      const k = m.t / m.dur; mix = 0.002 + 0.05 * Math.min(1, k * 1.3); fin = Math.min(1, Math.max(0, (k - 0.62) / 0.3)) * 0.08;
      f.uFinA.value.set(m.fin[0], m.fin[1], m.fin[2], m.fin[3]); f.uFinB.value = m.fin[4];
    }
    f.uMix.value = (mix / SUB) * 4; f.uFinW.value = fin;
    const s = this.srcs.splice(0, 4); f.uNS.value = s.length;
    s.forEach((o, i) => { f.uS.value.set([o.x, o.z, o.r, o.w / SUB], i * 4); f.uSP.value[i] = o.pig; });
    for (let i = 0; i < SUB; i++) this.pass(this.flow);
  }
}
