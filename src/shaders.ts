// Paint simulation shaders (GLSL ES 3.00). Rendered into ping-pong targets by sim.ts.

const SIM_HEAD = `
precision highp float;
precision highp sampler2D;
uniform sampler2D uA, uB;
uniform float uN;
layout(location=0) out vec4 oA;
layout(location=1) out vec4 oB;
const float RI = .94;
`;

// Thin-film paint flow. Each texel stores the AMOUNT of each pigment (height = sum):
// A = red, yellow, blue, white;  B.x = black.  A second set (C = r,y,b,w; B.y = black)
// is the visible SURFACE composition, so fresh paint poured on top shows its own color
// until it is stirred in. Flux between texels follows a lubrication law (∝ h³ ∇h, plus
// a weak linear term so thin films keep creeping) and carries the upwind texel's
// composition, so paint spreads in viscous domes with sharp fronts and is conserved.
export const FS_FLOW = SIM_HEAD + `
uniform sampler2D uC;
layout(location=2) out vec4 oC;
uniform float uK, uK1, uMix, uFinW;
uniform vec4 uFinA; uniform float uFinB;
uniform int uNS; uniform vec4 uS[4]; uniform float uSP[4];
bool inside(ivec2 c){ vec2 p = (vec2(c) + .5) / uN * 2. - 1.; return dot(p, p) < 1.; }
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  if(!inside(c)){ oA = vec4(0); oB = vec4(0); oC = vec4(0); return; }
  vec4 a = texelFetch(uA, c, 0), bb = texelFetch(uB, c, 0), sa = texelFetch(uC, c, 0);
  float b = bb.x, sb = bb.y;
  float h = a.x + a.y + a.z + a.w + b;
  float ih = h > 1e-7 ? 1. / h : 0.;
  vec4 dA = vec4(0), dS = vec4(0); float dB = 0., dSB = 0.;
  vec4 nS = vec4(0); float nSB = 0., nH = 0.;
  const ivec2 OFF[4] = ivec2[4](ivec2(1,0), ivec2(-1,0), ivec2(0,1), ivec2(0,-1));
  for(int k = 0; k < 4; k++){
    ivec2 q = c + OFF[k];
    if(!inside(q)) continue;
    vec4 an = texelFetch(uA, q, 0), bn4 = texelFetch(uB, q, 0), sn = texelFetch(uC, q, 0);
    float bn = bn4.x, hn = an.x + an.y + an.z + an.w + bn;
    float ha = .5 * (h + hn);
    float f = min(uK * ha * ha * ha + uK1 * ha, .22) * (h - hn);
    if(f > 0.){ dA -= f * a * ih; dB -= f * b * ih; dS -= f * sa * ih; dSB -= f * sb * ih; }
    else { float inv = hn > 1e-7 ? 1. / hn : 0.; dA -= f * an * inv; dB -= f * bn * inv; dS -= f * sn * inv; dSB -= f * bn4.y * inv; }
    nS += sn; nSB += bn4.y; nH += hn;
  }
  a = max(a + dA, 0.); b = max(b + dB, 0.); sa = max(sa + dS, 0.); sb = max(sb + dSB, 0.);
  float h2 = a.x + a.y + a.z + a.w + b;
  // visible composition (fractions)
  float st = sa.x + sa.y + sa.z + sa.w + sb;
  vec4 cs = st > 1e-7 ? sa / st : vec4(0); float csb = st > 1e-7 ? sb / st : 0.;
  if(uMix > 0. && nH > 1e-6){ cs = mix(cs, nS / nH, uMix); csb = mix(csb, nSB / nH, uMix); }
  if(uFinW > 0. && h2 > 1e-7){
    vec4 ca = a / h2; float cb = b / h2;
    ca = mix(ca, uFinA, uFinW); cb = mix(cb, uFinB, uFinW); a = ca * h2; b = cb * h2;
    cs = mix(cs, uFinA, uFinW); csb = mix(csb, uFinB, uFinW);
  }
  vec2 p = ((vec2(c) + .5) / uN * 2. - 1.) * RI;
  for(int i = 0; i < 4; i++){
    if(i >= uNS) break;
    vec2 d = p - uS[i].xy;
    float g = uS[i].w * exp(-dot(d, d) / (2. * uS[i].z * uS[i].z));
    int k = int(uSP[i] + .5);
    if(k == 4) b += g; else a[k] += g;
    float w = smoothstep(0., .0025, g);
    vec4 e = vec4(k == 0, k == 1, k == 2, k == 3);
    cs = mix(cs, e, w); csb = mix(csb, float(k == 4), w);
    h2 += g;
  }
  oA = a; oB = vec4(b, csb * h2, 0., 0.); oC = cs * h2;
}`;

// Stirring: semi-Lagrangian advection through a swirl around the tin axis plus the
// paddle's wake and a vortex at its tip.
export const FS_ADVECT = SIM_HEAD + `
uniform sampler2D uC;
layout(location=2) out vec4 oC;
uniform float uDt, uOm, uT;
uniform vec2 uTip, uTipV;
void main(){
  vec2 q = gl_FragCoord.xy / uN * 2. - 1.;
  if(dot(q, q) > 1.){ oA = vec4(0); oB = vec4(0); oC = vec4(0); return; }
  vec2 p = q * RI; float r = length(p);
  vec2 v = uOm * vec2(-p.y, p.x) * (1. - pow(r / RI, 4.)) * (.55 + .45 * sin(r * 7. - uT * 3.));
  vec2 d = p - uTip; float dd = dot(d, d);
  v += uTipV * exp(-dd / .012);
  v += vec2(-d.y, d.x) * uOm * 1.2 * exp(-dd / .03);
  vec2 s = p - v * uDt;
  float rm = RI * (1. - 3. / uN), rs = length(s);
  if(rs > rm) s *= rm / rs;
  vec2 uv = s / RI * .5 + .5;
  oA = texture(uA, uv); oB = texture(uB, uv); oC = texture(uC, uv);
}`;

export const FS_FILL = SIM_HEAD + `
layout(location=2) out vec4 oC;
uniform vec4 uCA; uniform float uCB, uLvl;
void main(){
  vec2 q = gl_FragCoord.xy / uN * 2. - 1.;
  if(dot(q, q) > 1.){ oA = vec4(0); oB = vec4(0); oC = vec4(0); return; }
  oA = uCA * uLvl; oB = vec4(uCB * uLvl, uCB * uLvl, 0., 0.); oC = uCA * uLvl;
}`;
