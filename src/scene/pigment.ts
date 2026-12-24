// Ported from jotun-applicator2027-invitation (src/scene/pigment.ts): the gold pigment curtain.
import settings from './settings.json'
import { createProgram, createVertices, type Uniforms } from './gl'

// A curtain of gold pigment that fills the screen and always rises.
// It folds like silk: gold on its face, royal blue where it turns over.
// Plain WebGL 2: one set of points, one shader, additive blending.

export const MAX_POINTS = 16

const vertexShader = /* glsl */ `
  uniform float uTime, uRise, uFill, uBurst, uScale, uPush, uFrame, uReading, uCalm;
  uniform vec4 uPoints[${MAX_POINTS}];
  uniform float uCount, uTrail, uRaise, uWiden, uCurl, uHeat;
  uniform float uSize, uBrightness, uThread, uSparkle, uBlur, uQuiet;
  uniform float uFold, uDensity, uStrength, uReach, uLift;
  uniform vec2 uHalf, uPointer;
  uniform vec3 uGold, uLight, uDeep, uBlue, uHighlight;
  uniform mat4 uView, uProjection;
  layout(location = 0) in vec3 position; // across, up, random seed
  out vec3 vColor;
  out float vAlpha;

  const float CAMERA = 10.0;

  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x),
               mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    float seed = position.z;
    float r1 = hash(seed * 91.7 + position.x);
    float r2 = hash(seed * 37.3 + position.y);

    // Two curtains, one behind the other, plus loose dust in the air
    float back = step(0.62, seed);
    float dust = step(0.97, seed);
    float z = mix(0.0, -3.0, back);
    float spread = (CAMERA - z) / CAMERA;

    // Always rising. Leaves at the top, returns at the bottom, both off screen.
    float up = fract(position.y + uRise * mix(0.7, 1.4, r1));
    float y = (up * 2.0 - 1.0) * uHalf.y * 1.2 * spread;

    // Most particles gather on threads, a few stray between them
    float wide = (position.x * 2.0 - 1.0) * (uHalf.x + 1.0) * spread;
    float thread = floor(wide / uThread);
    float x = (thread + 0.5 + (r2 - 0.5) * mix(0.3, 2.5, step(0.75, r1))) * uThread;

    // Folds sway sideways and travel upward with the pigment
    float phase = back * 2.4;
    float a = x * 1.9 * uDensity + sin(y * 0.75 - uTime * 0.38 + phase) * 1.3 + uTime * 0.08 + phase;
    float b = x * 3.7 * uDensity - y * 0.9 + uTime * 0.42 + phase * 2.0;
    float c = y * 0.5 - uTime * 0.3 + phase;
    vec3 p = vec3(x + uFold * (0.6 * sin(a) + 0.16 * sin(b) + 0.3 * sin(c)), y, z);
    p.z += uFold * (0.9 * cos(a) + 0.25 * cos(b));
    p.y += 0.12 * sin(b);

    // How the cloth faces us: 1 = flat, 0 = edge of a fold, negative = turned over
    float facing = 1.0 + uFold * uDensity * (1.14 * cos(a) + 0.59 * cos(b));
    float edge = exp(-facing * facing * 2.6);

    vec3 face = mix(uDeep, uGold, smoothstep(0.0, 1.8, facing + 0.5 * sin(b)));
    face = mix(face, uLight, edge * 0.85);
    vColor = mix(uBlue, face, smoothstep(-0.32, 0.02, facing));

    // Some threads carry less paint, and it runs out in places
    float paint = smoothstep(0.1, 0.7, noise(vec2(thread * 0.37, (y - uRise * 8.0) * 0.55)));
    float load = mix(0.45, 1.0, hash(thread + back * 57.0));
    float alpha = (0.25 + 0.75 * paint) * load * (0.5 + 0.75 * edge) * mix(1.0, 0.75, back);

    // Dust
    vec3 air = vec3(wide + 0.3 * sin(uTime * 0.3 + r2 * 40.0), y, (r2 - 0.55) * 8.0);
    p = mix(p, air, dust);
    vColor = mix(vColor, uGold, dust);
    alpha = mix(alpha, 0.6, dust);

    // Sparkle
    float spark = step(1.0 - 0.004 * uSparkle, r2) * pow(0.5 + 0.5 * sin(uTime * (0.8 + r1 * 1.6) + seed * 600.0), 12.0);
    alpha += spark * 1.4;
    vColor = mix(vColor, vec3(1.0, 0.93, 0.75), spark * 0.7);

    // First fill: the pigment climbs from the bottom with a loose, uneven tip
    float height = p.y / (uHalf.y * spread) * 0.5 + 0.5;
    float front = uFill * 1.7 - 0.25 + 0.12 * sin(x * 1.3 + 1.0);
    alpha *= 1.0 - smoothstep(front - 0.3 * r1 - 0.05, front, height);

    // Touch parts the pigment
    vec2 away = p.xy - uPointer;
    float force = uPush * uStrength * exp(-dot(away, away) / (uReach * uReach));
    vec2 dir = away / (length(away) + 0.001);
    p.xy += (dir + vec2(-dir.y, dir.x) * 0.5) * force * 0.9;
    p.z += force * (r1 - 0.2) * 1.8;

    // Rising lights: each one lifts and gently opens the threads around it, and leaves a
    // trail of highlighted gold that cools behind it
    float heat = 0.0;
    vec2 shift = vec2(0.0);
    for (int i = 0; i < ${MAX_POINTS}; i++) {
      if (float(i) >= uCount) break;
      vec4 point = uPoints[i];
      vec2 d = (p.xy - point.xy) / point.z;
      float tail = d.y < 0.0 ? uTrail : 1.0;
      float near = point.w * exp(-d.x * d.x - d.y * d.y / (tail * tail));
      heat += near;
      shift += near * point.z * vec2(d.x * uWiden - d.y / tail * uCurl, uRaise + d.x * uCurl);
    }
    p.xy += shift;
    float glow = min(heat, 1.3) * uHeat;
    float lit = smoothstep(0.03, 0.8, glow);
    vColor = mix(vColor, uHighlight, lit * 0.95);
    vColor = mix(vColor, vec3(1.0, 0.62, 0.2), smoothstep(0.7, 1.4, glow) * r2 * 0.55);
    alpha *= 1.0 + glow * 0.9;

    // Opening: the pigment lifts off toward the viewer
    p.z += uBurst * uLift * (r1 * 7.0 - 1.0);
    p.x *= 1.0 + uBurst * uLift * r2 * 0.5;

    vec4 view = uView * vec4(p, 1.0);
    float depth = -view.z;
    gl_Position = uProjection * view;

    // Depth of field: out of focus grains grow and fade
    float blur = uBlur * smoothstep(1.8, 7.0, abs(depth - CAMERA));
    float grain = mix(0.018, 0.036, r1 * r1) + spark * 0.02;
    grain *= 1.0 + glow * 0.3;
    gl_PointSize = clamp(uScale * uSize * grain * (1.0 + blur * 4.0) / max(depth, 0.1), 1.0, 64.0);
    alpha /= 1.0 + blur * 6.0;
    alpha *= 1.0 + uBurst * 0.5;
    alpha *= smoothstep(0.3, 1.5, depth);

    // Quieter behind the text, but never empty
    vec2 screen = gl_Position.xy / gl_Position.w * vec2(1.0, uFrame);
    float portrait = step(uHalf.x, uHalf.y / uFrame);
    vec2 area = mix(vec2(0.75, 0.8), vec2(1.35, 0.56), portrait);
    float quiet = 1.0 - smoothstep(0.5, 1.0, length((screen + vec2(0.0, 0.06)) / area));
    // The invitation text fills the screen, so keep a tall column calm behind it
    float column = 1.0 - smoothstep(0.6, 1.0, abs(screen.x) / mix(0.55, 1.12, portrait));
    alpha *= 1.0 - mix(quiet * uQuiet, max(uQuiet, 0.8) * column, uReading);

    // Ranking board: the pigment steps back while the list is up (lights stay bright)
    alpha *= 1.0 - uCalm * (1.0 - lit * 0.6);

    vAlpha = min(alpha, mix(1.3, 0.95, lit)) * uBrightness; // above 1 gold turns lemon
  }
`

const fragmentShader = /* glsl */ `
  in vec3 vColor;
  in float vAlpha;
  out vec4 color;

  vec3 toSRGB(vec3 c) {
    return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
  }

  void main() {
    float d = length(gl_PointCoord - 0.5);
    color = vec4(toSRGB(vColor), smoothstep(0.5, 0.1, d) * vAlpha);
  }
`

type RGB = [number, number, number]

export const hexToRGB = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

// Particle colours are mixed in linear light, then converted back in the fragment shader.
const toLinear = (hex: string) =>
  hexToRGB(hex).map((c) => (c < 0.04045 ? c * 0.0773993808 : (c * 0.9478672986 + 0.0521327014) ** 2.4))

export function createPigment(gl: WebGL2RenderingContext) {
  const uniforms = {
    uTime: 0,
    uRise: 0, // distance risen, in screens
    uFill: 0, // 0 = empty, 1 = the pigment has filled the screen
    uBurst: 0, // peaks at 1 while the invitation opens
    uHalf: [1, 1], // half the visible width and height at z = 0
    uScale: 1, // world size to pixels
    uFrame: 1, // canvas height compared to the visible screen (see bleed.ts)
    uPointer: [0, 0],
    uPush: 0,
    // Rising lights, for recording (see video.ts): position, size and force of each
    uPoints: new Float32Array(MAX_POINTS * 4),
    uCount: 0,
    uReading: 0, // 1 once the invitation text is showing
    uCalm: 0, // ranking board: how far the pigment steps back behind the list
    uView: new Array<number>(16).fill(0),
    uProjection: new Array<number>(16).fill(0),
  }
  let look: Uniforms = {}
  let background: RGB = [0, 0, 0]
  let data = new Float32Array()
  let drawCount = 0
  let program: ReturnType<typeof createProgram>
  let vertices: ReturnType<typeof createVertices>

  // Also called when a phone hands back a graphics context it had dropped.
  const setup = () => {
    program = createProgram(gl, vertexShader, fragmentShader)
    vertices = createVertices(gl, [3])
    vertices.upload(data)
  }

  // Copy the current settings into the shader.
  const apply = () => {
    const { colors, particles, motion, touch, opening, video } = settings
    background = hexToRGB(colors.background)
    look = {
      uGold: toLinear(colors.gold),
      uLight: toLinear(colors.goldLight),
      uDeep: toLinear(colors.goldDeep),
      uBlue: toLinear(colors.blue),
      uHighlight: toLinear(colors.highlight),
      uSize: particles.size,
      uBrightness: particles.brightness,
      uThread: particles.threadSpacing, // distance between threads
      uSparkle: particles.sparkle,
      uBlur: particles.depthBlur,
      uQuiet: particles.calmBehindText,
      uFold: motion.foldSize,
      uDensity: motion.foldDensity,
      uStrength: touch.strength,
      uReach: touch.radius,
      uLift: opening.burst,
      uTrail: video.trail,
      uRaise: video.lift,
      uWiden: video.spread,
      uCurl: video.curl,
      uHeat: video.highlight,
    }
  }

  const setCount = (count: number) => {
    // Per particle: position across, position up, random seed.
    data = new Float32Array(count * 3)
    for (let i = 0; i < data.length; i++) data[i] = Math.random()
    drawCount = count
    vertices.upload(data)
  }

  const draw = () => {
    gl.clearColor(...background, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE)
    program.use({ ...uniforms, ...look })
    vertices.draw(drawCount)
  }

  apply()
  setup()

  return {
    uniforms,
    setup,
    apply,
    setCount,
    draw,
    // Draw only the first particles, without rebuilding them.
    limit: (count: number) => {
      drawCount = count
    },
  }
}
