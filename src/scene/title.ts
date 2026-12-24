// The title assembles letter by letter out of rising grains, then the sharp image takes over.
// Same shaders and timing as the title in jotun-applicator2027-invitation (src/scene/artwork.ts).
// ranking-letters.png says which of the 17 letters each pixel belongs to (red = letter * 14 + 7);
// remake it if the title artwork changes.
import lettersUrl from '../assets/ranking-letters.png'
import settings from './settings.json'
import { createProgram, createVertices } from './gl'
import { hexToRGB } from './pigment'

const LETTERS = 17
const HAND_OVER = 0.6 // seconds for the page image to fade in over the canvas

const common = /* glsl */ `
  uniform vec4 uRect; // artwork position and size, in CSS px
  uniform vec2 uCanvas; // canvas size, in CSS px
  uniform float uTime, uFade;
  vec4 place(vec2 p) { return vec4(p / uCanvas * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0); }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`

const imageVertex = /* glsl */ `${common}
  layout(location = 0) in vec2 corner;
  out vec2 vUv;
  void main() {
    vUv = corner;
    gl_Position = place(uRect.xy + corner * uRect.zw);
  }
`

const titleFragment = /* glsl */ `${common}
  uniform sampler2D uImage, uLetters;
  uniform float uDelay, uStagger, uSeconds, uGlow;
  uniform vec3 uLight;
  in vec2 vUv;
  out vec4 color;
  void main() {
    vec4 ink = texture(uImage, vUv, -0.5);
    float letter = floor(texture(uLetters, vUv).r * 255.0 / 14.0);
    float q = (uTime - uDelay - letter * uStagger) / uSeconds;
    // The metal sets in patches while the last grains land
    float p = clamp((q - 0.5) / 0.5, 0.0, 1.0);
    float grain = noise(vUv * vec2(120.0, 57.0)) * 0.7 + noise(vUv * vec2(420.0, 200.0)) * 0.3;
    float solid = smoothstep(grain * 0.7, grain * 0.7 + 0.3, p);
    // A glint runs up each letter as it sets
    float sweep = 1.0 - vUv.y + vUv.x * 0.25;
    float row = fract(sweep * 2.0);
    float glint = exp(-pow((row - (q - 0.72) * 3.2) * 4.0, 2.0)) * step(0.6, q);
    float gold = smoothstep(0.05, 0.35, ink.r - ink.b);
    color = ink * solid;
    color.rgb += uLight * ink.a * solid * gold * ((1.0 - p) * 0.35 + glint * 0.4) * uGlow;
    color *= uFade;
  }
`

const titleVertex = /* glsl */ `${common}
  layout(location = 0) in vec3 target; // position in the title, letter
  layout(location = 1) in vec3 ink;
  layout(location = 2) in vec3 random;
  uniform float uDelay, uStagger, uSeconds, uRatio, uSize;
  uniform vec3 uGold, uLight;
  out vec3 vColor;
  out float vAlpha;

  void main() {
    float q = (uTime - uDelay - target.z * uStagger) / uSeconds;
    float k = clamp((q - random.x * 0.32) / (0.45 + 0.2 * random.y), 0.0, 1.0);
    float landed = 1.0 - pow(1.0 - k, 3.0);
    float loose = 1.0 - landed;

    // Drawn up out of the pigment below, swirling in as it closes on the letter
    vec2 end = uRect.xy + target.xy * uRect.zw;
    vec2 from = vec2((random.y - 0.5) * 0.9, 0.15 + 0.95 * random.z * random.z) * uRect.z;
    float turn = random.x * 6.2832 + k * 5.0;
    vec2 swirl = vec2(cos(turn), sin(turn)) * uRect.z * 0.1 * loose * sqrt(k);
    vec2 p = end + from * loose + swirl;

    vAlpha = smoothstep(0.0, 0.5, k) * mix(0.75, 0.6, landed) * (1.0 - smoothstep(0.62, 0.95, q)) * uFade;
    float flash = smoothstep(0.75, 0.97, k) * (1.0 - smoothstep(0.97, 1.0, k) * 0.7);
    vColor = mix(mix(uGold, uLight, random.z), ink * 1.1, smoothstep(0.55, 0.95, k)) + flash * uLight * 0.12;
    float size = mix(1.5, 1.25, landed) + loose * 1.7 * random.x * random.x;

    gl_Position = vAlpha > 0.0 ? place(p) : vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = max(size * uSize * uRatio * mix(1.0, uRect.z / 245.0, 0.25), 1.0);
  }
`

const grainFragment = /* glsl */ `
  in vec3 vColor;
  in float vAlpha;
  out vec4 color;
  void main() {
    color = vec4(vColor, smoothstep(0.5, 0.12, length(gl_PointCoord - 0.5)) * vAlpha);
  }
`

const load = async (url: string) => {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

const readPixels = (image: HTMLImageElement) => {
  const { naturalWidth: width, naturalHeight: height } = image
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0)
  return context.getImageData(0, 0, width, height).data
}

// Grains land on the artwork itself: mostly on the gold, fewer on the dark blue sides.
function sampleTitle(title: HTMLImageElement, letters: HTMLImageElement, count: number) {
  const { naturalWidth: width, naturalHeight: height } = title
  const ink = readPixels(title)
  const ids = readPixels(letters)
  const data = new Float32Array(count * 9)
  for (let i = 0, tries = 0; i < count && tries < count * 40; tries++) {
    const x = Math.floor(Math.random() * width)
    const y = Math.floor(Math.random() * height)
    const at = (y * width + x) * 4
    if (ink[at + 3] < 128 || Math.random() > 0.3 + ink[at] / 255) continue
    const letter = Math.floor(ids[at] / 14)
    const color = [ink[at] / 255, ink[at + 1] / 255, ink[at + 2] / 255]
    data.set([x / width, y / height, letter, ...color, Math.random(), Math.random(), Math.random()], i * 9)
    i++
  }
  return data
}

export type Title = Awaited<ReturnType<typeof createTitle>>

export async function createTitle(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement, image: HTMLImageElement, isSmall: boolean) {
  const [letters] = await Promise.all([load(lettersUrl), image.decode()])
  if (gl.isContextLost()) throw new Error('The graphics context was lost')
  const { title: intro, colors } = settings
  const count = isSmall ? intro.particlesPhone : intro.particlesDesktop

  const textures: WebGLTexture[] = []
  const picture = (source: HTMLImageElement, filter: number, premultiply: boolean) => {
    const unit = textures.length
    const handle = gl.createTexture()
    textures.push(handle)
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, handle)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    if (filter === gl.LINEAR_MIPMAP_LINEAR) gl.generateMipmap(gl.TEXTURE_2D)
    return unit
  }
  const titleUnit = picture(image, gl.LINEAR_MIPMAP_LINEAR, true)
  const lettersUnit = picture(letters, gl.NEAREST, false)

  const titleImage = createProgram(gl, imageVertex, titleFragment)
  titleImage.sampler('uImage', titleUnit)
  titleImage.sampler('uLetters', lettersUnit)
  const titleGrains = createProgram(gl, titleVertex, grainFragment)
  const quad = createVertices(gl, [2])
  quad.upload(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]))
  const titlePoints = createVertices(gl, [3, 3, 3])
  titlePoints.upload(sampleTitle(image, letters, count))

  const end = intro.delay + (LETTERS - 1) * intro.letterStagger + intro.letterSeconds
  let time = 0

  return {
    end,
    isDrawn: () => time >= end,
    isDone: () => time >= end + HAND_OVER + 1,
    advance(delta: number) { time += delta },
    draw() {
      const box = canvas.getBoundingClientRect()
      const { left, top, width, height } = image.getBoundingClientRect()
      const title = {
        uCanvas: [box.width, box.height],
        uRatio: canvas.width / box.width,
        uTime: time,
        uFade: 1,
        uSize: intro.particleSize,
        uGlow: intro.glow,
        uGold: hexToRGB(colors.gold),
        uLight: hexToRGB(colors.goldLight),
        uRect: [left - box.left, top - box.top, width, height],
        uDelay: intro.delay,
        uStagger: intro.letterStagger,
        uSeconds: intro.letterSeconds,
      }
      // Pictures cover what is behind them, grains add light.
      if (time < end + HAND_OVER) {
        textures.forEach((handle, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, handle) })
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        titleImage.use(title)
        quad.draw(4, gl.TRIANGLE_STRIP)
      }
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE)
      titleGrains.use(title)
      titlePoints.draw(count)
    },
    dispose() {
      for (const handle of textures) gl.deleteTexture(handle)
      for (const item of [titleImage, titleGrains, quad, titlePoints]) item.dispose()
    },
  }
}
