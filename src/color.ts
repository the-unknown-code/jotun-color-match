// Color science: spectral Kubelka–Munk pigment mixing (16 bands, 400–700 nm),
// CIE 1931 observer (multi-lobe analytic fit) under D65, sRGB output, CIEDE2000 scoring.

export type Lab = [number, number, number];
export type RGB = [number, number, number];
export type Amounts = [number, number, number, number, number];
export interface Mix { rgb: RGB; hex: string; lab: Lab; lin: RGB }
export interface Target extends Mix { recipe: Amounts; name: string }

export const NW = 16;
export const WL = Array.from({ length: NW }, (_, i) => 400 + i * 20);
const D65 = [82.75, 93.43, 104.86, 117.81, 115.92, 109.35, 104.79, 104.41, 100, 95.79, 90.01, 87.7, 83.7, 80.21, 78.28, 71.61];
const lobe = (x: number, m: number, a: number, b: number) => Math.exp(-0.5 * ((x - m) / (x < m ? a : b)) ** 2);
const CMF = WL.map((l) => [
  1.056 * lobe(l, 599.8, 37.9, 31) + 0.362 * lobe(l, 442, 16, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437, 11.8, 36) + 0.681 * lobe(l, 459, 26, 13.8),
]);
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const gau = (x: number, m: number, s: number) => Math.exp(-0.5 * ((x - m) / s) ** 2);

// `str` is the pigment's relative scattering power (two-constant Kubelka–Munk with K = S·(K/S)):
// white scatters most, so it lightens; phthalo blue and black scatter little and absorb a lot, so a
// little goes a long way.
export interface Pigment { id: string; name: string; short: string; ui: string; str: number; KS: number[] }
const P = (id: string, name: string, short: string, ui: string, str: number, R: (l: number) => number): Pigment =>
  ({ id, name, short, ui, str, KS: WL.map((l) => { const r = R(l); return (1 - r) ** 2 / (2 * r); }) });
export const PIG: Pigment[] = [
  P('red', 'Cadmium Red', 'Red', '#e1423e', 0.4, (l) => 0.03 + 0.86 * sig((l - 608) / 10)),
  P('yellow', 'Hansa Yellow', 'Yellow', '#f9dc1c', 0.6, (l) => 0.05 + 0.86 * sig((l - 512) / 13)),
  P('blue', 'Phthalo Blue', 'Blue', '#1565c0', 0.15, (l) => 0.025 + 0.42 * gau(l, 458, 38) + 0.05 * sig((l - 680) / 15)),
  P('white', 'Titanium White', 'White', '#f5f5f2', 1.0, (l) => 0.93 - 0.05 * gau(l, 400, 20)),
  P('black', 'Mars Black', 'Black', '#2b2b2b', 0.25, () => 0.032),
];

// White-normalised, D65-adapted spectral weights: XYZ = Σ R(λ)·W(λ). Shared with the GPU shader.
const Wn = [0, 0, 0];
WL.forEach((_, i) => { for (let c = 0; c < 3; c++) Wn[c] += D65[i] * CMF[i][c]; });
export const SPEC_W: number[] = []; // 16 × vec3
WL.forEach((_, i) => {
  SPEC_W.push(D65[i] * CMF[i][0] / Wn[0] * 0.95047, D65[i] * CMF[i][1] / Wn[1], D65[i] * CMF[i][2] / Wn[2] * 1.08883);
});

const gam = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const ungam = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const xyz2lin = ([X, Y, Z]: number[]): RGB => [
  3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z,
].map((v) => Math.min(1, Math.max(0, v))) as RGB;

export function rgbToLab(rgb: RGB): Lab {
  const [r, g, b] = rgb.map((v) => ungam(v / 255));
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export const toHex = (rgb: RGB) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

export function mixPaint(a: number[]): Mix | null {
  let W = 0; const KS = new Float64Array(NW);
  a.forEach((m, i) => { if (m <= 0) return; const w = m * PIG[i].str; W += w; for (let k = 0; k < NW; k++) KS[k] += w * PIG[i].KS[k]; });
  if (!W) return null;
  const xyz = [0, 0, 0];
  for (let k = 0; k < NW; k++) {
    const v = KS[k] / W, R = 1 + v - Math.sqrt(v * v + 2 * v);
    xyz[0] += R * SPEC_W[k * 3]; xyz[1] += R * SPEC_W[k * 3 + 1]; xyz[2] += R * SPEC_W[k * 3 + 2];
  }
  const lin = xyz2lin(xyz);
  const rgb = lin.map((v) => Math.round(255 * gam(v))) as RGB;
  return { rgb, lin, hex: toHex(rgb), lab: rgbToLab(rgb) };
}

// The paint buttons show exactly the color each paint has when poured on its own.
PIG.forEach((p, i) => { const a = [0, 0, 0, 0, 0]; a[i] = 1; p.ui = mixPaint(a)!.hex; });

export function dE00([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const d = 180 / Math.PI, r = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7))), A1 = (1 + G) * a1, A2 = (1 + G) * a2;
  const c1 = Math.hypot(A1, b1), c2 = Math.hypot(A2, b2);
  const hh = (a: number, b: number) => { if (!a && !b) return 0; const h = Math.atan2(b, a) * d; return h < 0 ? h + 360 : h; };
  const h1 = hh(A1, b1), h2 = hh(A2, b2), dL = L2 - L1, dC = c2 - c1;
  let dh = 0; if (c1 * c2) { dh = h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * r), Lm = (L1 + L2) / 2, cm = (c1 + c2) / 2;
  let hm = h1 + h2; if (c1 * c2) hm = Math.abs(h1 - h2) > 180 ? (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2 : (h1 + h2) / 2;
  const T = 1 - 0.17 * Math.cos((hm - 30) * r) + 0.24 * Math.cos(2 * hm * r) + 0.32 * Math.cos((3 * hm + 6) * r) - 0.2 * Math.cos((4 * hm - 63) * r);
  const th = 30 * Math.exp(-(((hm - 275) / 25) ** 2)), Rc = 2 * Math.sqrt(cm ** 7 / (cm ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2), SC = 1 + 0.045 * cm, SH = 1 + 0.015 * cm * T;
  const RT = -Math.sin(2 * th * r) * Rc;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

// ΔE00 → accuracy. 100 only when visually indistinguishable (ΔE ≤ 1).
export const scoreOf = (e: number) => (e <= 1 ? 100 : Math.max(1, Math.min(99, Math.round(100 * Math.exp(-Math.pow((e - 1) / 26, 1.4))))));
export const tierOf = (s: number) => (s === 100 ? 5 : s >= 99 ? 4 : s >= 95 ? 3 : s >= 90 ? 2 : s >= 75 ? 1 : 0);
export const TIER_WORD = ['Keep practicing', 'Close', 'Excellent', 'Superb', 'Practically identical', 'Perfect match'];

// Best single change to the player's own mix ("Needed more Red").
export function tipOf(you: number[], target: Lab): string {
  const base = mixPaint(you); if (!base) return '';
  const d0 = dE00(base.lab, target); if (d0 <= 1) return 'Spot on';
  const tot = you.reduce((a, b) => a + b, 0);
  let best = { gain: 0, txt: '' };
  for (let i = 0; i < 5; i++) for (const sgn of [1, -1]) for (const f of [0.03, 0.1, 0.25, 0.5]) {
    const t = you.slice(); t[i] = Math.max(0, t[i] + sgn * f * tot); if (t[i] === you[i]) continue;
    const m = mixPaint(t); if (!m) continue;
    const g = d0 - dE00(m.lab, target);
    if (g > best.gain) best = { gain: g, txt: `Needed ${sgn > 0 ? 'more' : 'less'} ${PIG[i].short}` };
  }
  return best.txt || 'Very close';
}
export function recipeText(t: number[]): string {
  const tt = t.reduce((a, b) => a + b, 0);
  const main = t.map((v, i) => ({ v, i })).filter((o) => o.v / tt >= 0.08).sort((a, b) => b.v - a.v);
  const unit = Math.min(...main.map((o) => o.v));
  const parts = main.map((o) => { const p = Math.round((o.v / unit) * 2) / 2; return `${p % 1 ? p.toFixed(1) : p} ${PIG[o.i].short}`; });
  const drops = t.map((v, i) => ({ v, i })).filter((o) => o.v > 0 && o.v / tt < 0.08).map((o) => `a drop of ${PIG[o.i].short}`);
  return parts.join(' : ') + (drops.length ? ' + ' + drops.join(' + ') : '');
}

// ── deterministic targets ──
export function hashStr(s: string) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(a: number) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const HUES: [number, ...string[]][] = [[25, 'Crimson', 'Rose', 'Raspberry', 'Cherry'], [50, 'Coral', 'Terracotta', 'Brick', 'Salmon'], [72, 'Apricot', 'Rust', 'Copper', 'Clay'], [92, 'Ochre', 'Honey', 'Amber', 'Mustard'], [112, 'Lemon', 'Straw', 'Butter', 'Saffron'], [140, 'Olive', 'Chartreuse', 'Lime', 'Pear'], [175, 'Fern', 'Moss', 'Sage', 'Jade'], [215, 'Teal', 'Spruce', 'Lagoon', 'Mint'], [255, 'Cerulean', 'Denim', 'Ocean', 'Glacier'], [295, 'Indigo', 'Cobalt', 'Cornflower', 'Navy'], [330, 'Amethyst', 'Plum', 'Violet', 'Lilac'], [361, 'Magenta', 'Orchid', 'Fuchsia', 'Mulberry']];
function nameOf(lab: Lab, r: () => number) {
  const [L, a, b] = lab, C = Math.hypot(a, b); let h = (Math.atan2(b, a) * 180) / Math.PI; if (h < 0) h += 360;
  const pk = <T,>(x: T[]) => x[Math.floor(r() * x.length)];
  const noun = C < 8 ? pk(['Slate', 'Pebble', 'Ash', 'Graphite', 'Fog']) : pk(HUES.find((x) => h < x[0])!.slice(1) as string[]);
  const adj = L > 78 ? ['Pale', 'Soft', 'Misty', 'Powder'] : L > 60 ? (C > 35 ? ['Bright', 'Sunlit', 'Vivid', 'Fresh'] : ['Dusty', 'Faded', 'Hazy', 'Gentle'])
    : L > 40 ? (C > 35 ? ['Rich', 'Bold', 'Lush', 'Velvet'] : ['Muted', 'Smoky', 'Weathered', 'Stony']) : ['Deep', 'Dark', 'Midnight', 'Burnt'];
  return pk(adj) + ' ' + noun;
}
export function makeTarget(seed: string): Target {
  const r = rng(hashStr('paintswirl:' + seed));
  for (let t = 0; t < 80; t++) {
    const a: Amounts = [0, 0, 0, 0, 0], n = r() < 0.4 ? 1 : r() < 0.8 ? 2 : 3;
    const ord = [0, 1, 2].map((i) => [r(), i]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    for (let k = 0; k < n; k++) a[ord[k]] = Math.round((3 + r() * 22) * 2) / 2;
    const st = r();
    if (st < 0.4) a[3] = Math.round(10 + r() * 55);
    else if (st < 0.65) { a[3] = Math.round(r() * 20); a[4] = Math.round((0.5 + r() * 2.5) * 2) / 2; }
    else if (st < 0.8) a[4] = Math.round((0.5 + r() * 1.5) * 2) / 2;
    if (a.reduce((x, y) => x + y) > 110) continue;
    const m = mixPaint(a)!; const C = Math.hypot(m.lab[1], m.lab[2]);
    if (m.lab[0] < 18 || m.lab[0] > 94 || (C < 6 && r() > 0.15)) continue;
    return { ...m, recipe: a, name: nameOf(m.lab, r) };
  }
  const a: Amounts = [10, 10, 0, 30, 0];
  return { ...mixPaint(a)!, recipe: a, name: 'Soft Coral' };
}
