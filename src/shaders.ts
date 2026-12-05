// GLSL ES 3.00 sources. Scene units: tin outer radius 1, axis = +Y, floor at y = 0.

export const VS = `#version 300 es
in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0., 1.); }`;

const SIM_HEAD = `#version 300 es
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

// The studio scene, ray-cast analytically per pixel; only the paint is ray-marched,
// and only inside the tin's opening.
export const FS_SCENE = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 o;
uniform vec2 uRes, uOff;
uniform vec3 uEye, uFw, uRt, uUp;
uniform float uTan;
uniform sampler2D uA, uB, uC, uLabel;
uniform float uCanX, uHeadY, uHMax, uN;
uniform vec4 uSt[2]; uniform vec2 uStR[2]; uniform vec3 uStC[2];
uniform vec4 uDr[6]; uniform vec3 uDrC[6]; uniform int uNDr;
uniform mat3 uPadM; uniform vec3 uPadC, uPadH, uPadPaint; uniform float uPadOn;
uniform float uKS[80]; uniform vec3 uSW[16]; uniform float uStr[5];
uniform vec3 uPigC[5];
uniform vec3 uBg;

const float RO = 1., RI = .94, CH = 2.1, YB = 1.3, RB = .9; // pail: radius RB at the base, RO at the top
const vec3 LD = vec3(-0.4767, 0.8344, -0.2765); // towards the key light
const mat3 X2R = mat3(3.2406, -.9689, .0557, -1.5372, 1.8758, -.204, -.4986, .0415, 1.057);

vec3 env(vec3 d){
  vec3 c = mix(vec3(.6, .58, .55), vec3(.96, .95, .93), smoothstep(-.3, .7, d.y));
  c += 1.7 * smoothstep(.93, .985, dot(d, LD));
  c += .55 * smoothstep(.78, .95, dot(d, normalize(vec3(.75, .5, .45))));
  c += .25 * smoothstep(.0, .25, d.y) * smoothstep(.6, .0, abs(d.x));
  return c * mix(1., .72, smoothstep(.05, -.4, d.y));
}
vec2 cyl(vec3 ro, vec3 rd, vec2 c, float r){
  vec2 oc = ro.xz - c, d = rd.xz;
  float a = dot(d, d), b = dot(oc, d), k = dot(oc, oc) - r * r, h = b * b - a * k;
  if(h < 0. || a < 1e-9) return vec2(-1.);
  h = sqrt(h); return vec2(-b - h, -b + h) / a;
}
float sph(vec3 ro, vec3 rd, vec3 c, float r){
  vec3 oc = ro - c; float b = dot(oc, rd), h = b * b - dot(oc, oc) + r * r;
  return h < 0. ? -1. : -b - sqrt(h);
}
float box(vec3 ro, vec3 rd, vec3 h, out vec3 n){
  vec3 m = 1. / (rd + vec3(1e-7)), k = abs(m) * h, t1 = -ro * m - k, t2 = -ro * m + k;
  float tn = max(max(t1.x, t1.y), t1.z), tf = min(min(t2.x, t2.y), t2.z);
  if(tn > tf || tf < 0.) return -1.;
  n = -sign(rd) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
  return tn;
}
float capsule(vec3 ro, vec3 rd, vec3 pa, vec3 pb, float r){
  vec3 ba = pb - pa, oa = ro - pa;
  float baba = dot(ba, ba), bard = dot(ba, rd), baoa = dot(ba, oa), rdoa = dot(rd, oa), oaoa = dot(oa, oa);
  float a = baba - bard * bard, b = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - r * r * baba, h = b * b - a * c;
  if(h >= 0.){
    float t = (-b - sqrt(h)) / a, y = baoa + t * bard;
    if(y > 0. && y < baba) return t;
    vec3 oc = y <= 0. ? oa : ro - pb; b = dot(rd, oc); c = dot(oc, oc) - r * r; h = b * b - c;
    if(h > 0.) return -b - sqrt(h);
  }
  return -1.;
}
vec2 suv(vec2 xz){
  vec2 p = xz - vec2(uCanX, 0.);
  float rm = RI * (1. - 3. / uN), r = length(p);
  if(r > rm) p *= rm / r;
  return p / RI * .5 + .5;
}
float H(vec2 xz){ vec2 u = suv(xz); vec4 a = texture(uA, u); return a.x + a.y + a.z + a.w + texture(uB, u).x; }
vec3 km(vec4 a, float b){
  vec4 w = a * vec4(uStr[0], uStr[1], uStr[2], uStr[3]); float w4 = b * uStr[4];
  float W = w.x + w.y + w.z + w.w + w4;
  if(W < 1e-8) return vec3(.5);
  w /= W; w4 /= W;
  vec3 xyz = vec3(0);
  for(int k = 0; k < 16; k++){
    float s = w.x * uKS[k] + w.y * uKS[16 + k] + w.z * uKS[32 + k] + w.w * uKS[48 + k] + w4 * uKS[64 + k];
    xyz += (1. + s - sqrt(s * s + 2. * s)) * uSW[k];
  }
  return clamp(X2R * xyz, 0., 1.);
}
float openTo(vec3 p, vec3 d, float soft){ // does a ray from inside the tin leave through the opening?
  if(d.y <= 0.) return 0.;
  vec2 q = p.xz + d.xz * ((CH - p.y) / d.y) - vec2(uCanX, 0.);
  return smoothstep(RI, RI - soft, length(q));
}
vec3 glossy(vec3 alb, vec3 n, vec3 rd, float lit, float amb){
  vec3 r = reflect(rd, n);
  float fr = .04 + .96 * pow(1. - max(dot(n, -rd), 0.), 5.);
  // key light + a soft fill from the camera side, so a color reads as itself from the front
  return alb * (amb + .45 * lit * max(dot(n, LD), 0.) + .3 * max(dot(n, -rd), 0.)) + fr * env(r) * .6 + lit * 1.4 * pow(max(dot(r, LD), 0.), 90.);
}

void main(){
  vec2 ndc = (gl_FragCoord.xy + uOff) / uRes * 2. - 1.;
  vec3 ro = uEye, rd = normalize(uFw + ndc.x * uTan * (uRes.x / uRes.y) * uRt + ndc.y * uTan * uUp);
  vec2 cc = vec2(uCanX, 0.);
  float T = 1e9; int id = 0; vec3 n = vec3(0, 1, 0); float aux = 0.;

  if(rd.y < 0.){ T = -ro.y / rd.y; id = 1; }
  { // tapered pail wall: r(y) = RB + (RO - RB) * y / CH
    float k = (RO - RB) / CH; vec2 oc = ro.xz - cc; float rr = RB + k * ro.y;
    float A = dot(rd.xz, rd.xz) - k * k * rd.y * rd.y, B = dot(oc, rd.xz) - k * rd.y * rr, C = dot(oc, oc) - rr * rr, h = B * B - A * C;
    if(h > 0.){ float t = (-B - sqrt(h)) / A, y = ro.y + rd.y * t; if(t > 0. && t < T && y > 0. && y < CH){ T = t; id = 2; } }
  }

  float tTop = (CH - ro.y) / rd.y; bool open = false;
  if(rd.y < 0. && tTop > 0. && tTop < T){
    float r = length(ro.xz + rd.xz * tTop - cc);
    if(r < RO + .012 && r > RI - .012){ T = tTop; id = 3; } else if(r <= RI - .012) open = true;
  }
  if(open){
    vec2 ti = cyl(ro, rd, cc, RI);
    float tEnd = ti.y; int idE = 4;
    if(ro.y + rd.y * tEnd <= YB){ tEnd = (YB - ro.y) / rd.y; idE = 5; }
    T = tEnd; id = idE;
    if(uHMax > .0005){
      float t0 = max(tTop, (YB + uHMax - ro.y) / rd.y);
      if(t0 < tEnd){
        float dt = (tEnd - t0) / 28., ta = t0, tb = t0; bool hit = false;
        for(int i = 1; i <= 28; i++){
          tb = t0 + dt * float(i); vec3 p = ro + rd * tb;
          if(p.y < YB + H(p.xz)){ hit = true; break; }
          ta = tb;
        }
        if(hit){
          for(int j = 0; j < 5; j++){ float tm = .5 * (ta + tb); vec3 p = ro + rd * tm; if(p.y < YB + H(p.xz)) tb = tm; else ta = tm; }
          vec3 p = ro + rd * tb;
          if(H(p.xz) > .0015){ T = tb; id = 6; }
        }
      }
    }
  }

  // dispenser head, nozzles and caps
  float hy = CH + .95 + uHeadY;
  vec3 bn; float tb = box(ro - vec3(0., hy + .15, -.26), rd, vec3(.74, .15, .18), bn);
  if(tb > 0. && tb < T){ T = tb; id = 7; n = bn; }
  for(int i = 0; i < 5; i++){
    float x = -.5 + .25 * float(i);
    vec2 nc = vec2(x, -.26);
    vec2 tn = cyl(ro, rd, nc, .03);
    if(tn.x > 0. && tn.x < T){ float y = ro.y + rd.y * tn.x; if(y > hy - .3 && y < hy){ T = tn.x; id = 8; n = normalize(vec3(ro.xz + rd.xz * tn.x - nc, 0.).xzy); } }
    tn = cyl(ro, rd, nc, .058);
    if(tn.x > 0. && tn.x < T){ float y = ro.y + rd.y * tn.x; if(y > hy - .21 && y < hy - .05){ T = tn.x; id = 9; aux = float(i); vec2 q = ro.xz + rd.xz * tn.x - nc; n = normalize(vec3(q.x, 0., q.y)); } }
    float tc = (hy - .05 - ro.y) / rd.y;
    if(tc > 0. && tc < T && length(ro.xz + rd.xz * tc - nc) < .058){ T = tc; id = 9; aux = float(i); n = vec3(0, 1, 0); }
    float ts = sph(ro, rd, vec3(x, hy + .17, -.08), .042);
    if(ts > 0. && ts < T){ T = ts; id = 9; aux = float(i); n = normalize(ro + rd * ts - vec3(x, hy + .17, -.08)); }
  }

  // falling streams: vertical cones from the nozzle down to the paint
  for(int s = 0; s < 2; s++){
    vec4 S = uSt[s];
    if(S.z <= S.w) continue;
    float k = (uStR[s].x - uStR[s].y) / (S.z - S.w), r0 = uStR[s].y - k * S.w;
    vec2 oc = ro.xz - S.xy; float rr = r0 + k * ro.y;
    float A = dot(rd.xz, rd.xz) - k * k * rd.y * rd.y, B = dot(oc, rd.xz) - k * rd.y * rr, C = dot(oc, oc) - rr * rr;
    float h = B * B - A * C;
    if(h > 0. && abs(A) > 1e-7){
      h = sqrt(h);
      for(int j = 0; j < 2; j++){
        float t = (-B + (j == 0 ? -h : h)) / A;
        float y = ro.y + rd.y * t;
        if(t > 0. && t < T && y > S.w && y < S.z){
          vec2 q = ro.xz + rd.xz * t - S.xy;
          T = t; id = 10; aux = float(s); n = normalize(vec3(q.x, -k * (r0 + k * y), q.y)); break;
        }
      }
    }
  }
  for(int i = 0; i < 6; i++){
    if(i >= uNDr) break;
    float t = sph(ro, rd, uDr[i].xyz, uDr[i].w);
    if(t > 0. && t < T){ T = t; id = 11; aux = float(i); n = normalize(ro + rd * t - uDr[i].xyz); }
  }
  // wire bail handle resting behind the tin, and its two lugs
  if(length(cross(rd, vec3(uCanX, CH, 0.) - ro)) < 1.3){
    vec3 pa = vec3(uCanX + 1.05, CH - .2, 0.);
    for(int i = 1; i <= 12; i++){
      float th = 3.14159 * float(i) / 12.;
      vec3 pb = vec3(uCanX + 1.05 * cos(th), CH - .2 + .14 * sin(th), -1.05 * sin(th));
      float t = capsule(ro, rd, pa, pb, .013);
      if(t > 0. && t < T){ T = t; id = 8; vec3 pp = ro + rd * t - pa, ba = pb - pa; n = normalize(pp - clamp(dot(pp, ba) / dot(ba, ba), 0., 1.) * ba); }
      pa = pb;
    }
    for(int s = -1; s <= 1; s += 2){
      vec3 c = vec3(uCanX + float(s) * 1.0, CH - .2, 0.);
      float t = sph(ro, rd, c, .055);
      if(t > 0. && t < T){ T = t; id = 13; n = normalize(ro + rd * t - c); }
    }
  }
  vec3 lp = vec3(0);
  if(uPadOn > .5){
    vec3 lro = uPadM * (ro - uPadC), lrd = uPadM * rd, ln;
    float t = box(lro, lrd, uPadH, ln);
    if(t > 0. && t < T){ T = t; id = 12; n = transpose(uPadM) * ln; lp = lro + lrd * t; }
  }

  vec3 p = ro + rd * T, col = uBg;
  vec2 q = p.xz - cc; float rq = length(q);
  if(id == 1){
    float sh = smoothstep(RO * .55, RO * 1.7, length(q + LD.xz / LD.y * CH * .35));
    float ao = smoothstep(RO - .02, RO + .4, rq);
    col = uBg * mix(.74, 1., sh) * mix(.82, 1., ao);
  } else if(id == 2){
    float k = (RO - RB) / CH, rr = RB + k * p.y;
    vec3 nr = normalize(vec3(q.x, -k * rr, q.y));
    // rolled stiffening beads pressed into the red band, and one at the foot
    float db = 0.;
    for(int i = 0; i < 4; i++){
      float c = CH * (i == 0 ? .955 : i == 1 ? .86 : i == 2 ? .785 : .02), w = i == 3 ? .02 : .022;
      float d = (p.y - c) / w; db += -2. * d / w * exp(-d * d) * (i == 3 ? .006 : .009);
    }
    n = normalize(nr - vec3(0, db, 0));
    vec3 r = reflect(rd, n);
    vec3 metal = env(r) * vec3(.86, .87, .9);
    vec4 lab = texture(uLabel, vec2(atan(q.x, q.y) / 6.2832 + .5, 1. - p.y / CH));
    float fr = .05 + .95 * pow(1. - max(dot(n, -rd), 0.), 5.);
    vec3 paint = lab.rgb * (.7 + .3 * max(dot(n, LD), 0.) + .2 * max(dot(n, -rd), 0.)) + fr * env(r) * .8
               + 1.3 * pow(max(dot(r, LD), 0.), 50.) + .35 * smoothstep(.9, .99, dot(r, normalize(vec3(.75, .5, .45))));
    col = mix(metal, paint, lab.a);
  } else if(id == 3){
    float s = clamp((rq - (RO + RI) * .5) / ((RO - RI) * .5 + .012), -1., 1.);
    n = normalize(vec3(q.x / rq * s, sqrt(1. - s * s), q.y / rq * s));
    col = env(reflect(rd, n)) * vec3(.93, .94, .96);
  } else if(id == 4){
    n = -vec3(q.x, 0., q.y) / rq;
    float lit = openTo(p, LD, .06);
    vec3 r = reflect(rd, n);
    col = vec3(.5, .5, .52) * (.3 + .7 * lit * max(dot(n, LD), 0.)) * mix(.7, 1., smoothstep(YB, CH, p.y))
        + .35 * mix(vec3(.4), env(r), openTo(p, r, .1));
  } else if(id == 5){
    float lit = openTo(p, LD, .06);
    vec3 r = reflect(rd, vec3(0, 1, 0));
    col = vec3(.6, .6, .62) * (.35 + .55 * lit) * (.96 + .04 * sin(rq * 70.)) + .25 * mix(vec3(.4), env(r), openTo(p, r, .1));
  } else if(id == 6){
    float e = 2. * RI / uN;
    float hx = H(p.xz + vec2(e, 0.)) - H(p.xz - vec2(e, 0.)), hz = H(p.xz + vec2(0., e)) - H(p.xz - vec2(0., e));
    n = normalize(vec3(-hx, 2. * e, -hz));
    vec2 u = suv(p.xz);
    vec3 alb = km(texture(uC, u), texture(uB, u).y);
    float lit = openTo(p, LD, .08);
    vec3 r = reflect(rd, n);
    float fr = .04 + .96 * pow(1. - max(dot(n, -rd), 0.), 5.);
    vec3 refl = mix(vec3(.42, .42, .44) * (.5 + .5 * alb), env(r), openTo(p, r, .12));
    col = alb * (.58 + .45 * lit * max(dot(n, LD), 0.)) * mix(.85, 1., smoothstep(RI, RI - .2, rq))
        + fr * refl * .8 + lit * 1.8 * pow(max(dot(r, LD), 0.), 140.);
  } else if(id == 7){
    col = vec3(.8, .8, .81) * (.5 + .5 * max(dot(n, LD), 0.)) + .12 * env(reflect(rd, n));
  } else if(id == 8){
    col = env(reflect(rd, n)) * .95;
  } else if(id == 9){
    col = glossy(uPigC[int(aux + .5)], n, rd, 1., .42);
  } else if(id == 10 || id == 11){
    vec3 c = id == 10 ? uStC[int(aux + .5)] : uDrC[int(aux + .5)];
    float lit = (rq < RI && p.y < CH) ? openTo(p, LD, .06) : 1.;
    col = glossy(c, n, rd, lit, .45);
  } else if(id == 13){
    col = vec3(.55, .56, .58) * (.5 + .5 * max(dot(n, LD), 0.)) + .45 * env(reflect(rd, n));
  } else if(id == 12){
    float g = .5 + .5 * sin(lp.x * 60. + sin(lp.z * 35. + lp.x * 5.) * 1.6);
    vec3 alb = mix(vec3(.7, .54, .37), vec3(.86, .72, .54), g);
    alb = mix(alb, uPadPaint, smoothstep(-uPadH.x + .3, -uPadH.x + .24, lp.x));
    col = alb * (.45 + .6 * max(dot(n, LD), 0.)) + .05 * env(reflect(rd, n));
  }
  o = vec4(pow(col, vec3(1. / 2.2)), 1.);
}`;
