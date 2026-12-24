// The LED ranking backdrop: the gold pigment of the Applicator Night invitation in its ?video
// mode (lights rise through it by themselves), with the title assembling in the middle.
// Ported from jotun-applicator2027-invitation (src/scene/index.ts), without touch or opening.
import settings from './settings.json'
import { createPigment, MAX_POINTS } from './pigment'
import { createRise } from './rise'
import { createTitle, type Title } from './title'

const CAMERA_DISTANCE = 10
const SLOPE = Math.tan(Math.PI / 8)
const NEAR = 0.1
const FAR = 50

const easeOut = (x: number) => 1 - (1 - x) ** 3
const damp = (a: number, b: number, rate: number, delta: number) => { const t = 1 - Math.exp(-rate * delta); return (1 - t) * a + t * b }

function lookAtCentre(x: number, y: number, z: number) {
  const length = Math.hypot(x, y, z)
  const [bx, by, bz] = [x / length, y / length, z / length]
  const side = Math.hypot(bx, bz)
  const [rx, rz] = [bz / side, -bx / side]
  const [ux, uy, uz] = [by * rz, bz * rx - bx * rz, -by * rx]
  return [rx, ux, bx, 0, 0, uy, by, 0, rz, uz, bz, 0, 0, 0, -length, 1]
}

export function initScene(canvas: HTMLCanvasElement, titleImage: HTMLImageElement, onTitleDrawn: () => void) {
  let calm = 0
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'high-performance' })
  if (!gl) throw new Error('WebGL 2 is unavailable')
  gl.enable(gl.BLEND)

  const { uniforms, setCount, draw: drawPigment } = createPigment(gl)
  const isSmall = window.innerWidth < 600 || window.innerHeight < 480
  setCount(isSmall ? settings.particles.countPhone : settings.particles.countDesktop)
  const rise = createRise()
  let title: Title | undefined
  createTitle(gl, canvas, titleImage, isSmall).then((t) => (title = t), (e) => { console.warn('Title particles unavailable', e); onTitleDrawn() })

  const render = () => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    drawPigment()
    title?.draw()
  }

  const camera = { x: 0, y: 0 }
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    const ratio = Math.min(window.devicePixelRatio, 2)
    canvas.width = Math.floor(width * ratio)
    canvas.height = Math.floor(height * ratio)
    const aspect = width / height, depth = NEAR - FAR
    uniforms.uProjection = [1 / (SLOPE * aspect), 0, 0, 0, 0, 1 / SLOPE, 0, 0, 0, 0, (FAR + NEAR) / depth, -1, 0, 0, (2 * FAR * NEAR) / depth, 0]
    const half = SLOPE * CAMERA_DISTANCE
    uniforms.uHalf = [half * aspect, half]
    uniforms.uScale = canvas.height / (2 * SLOPE)
    uniforms.uFrame = 1
  }
  new ResizeObserver(resize).observe(canvas)
  resize()

  let fill = 0, previous = performance.now(), drawn = false
  const animate = (time: number) => {
    requestAnimationFrame(animate)
    const delta = Math.min(Math.max(time - previous, 0) / 1000, 0.1)
    previous = time
    const { motion } = settings
    fill = Math.min(1, fill + delta / motion.fillSeconds)
    uniforms.uTime += delta * motion.swaySpeed
    uniforms.uRise += delta * motion.riseSpeed
    uniforms.uFill = easeOut(fill)
    uniforms.uCalm = damp(uniforms.uCalm, calm, 1.2, delta)

    const { uHalf } = uniforms, rising = rise(delta)
    uniforms.uCount = Math.min(rising.points.length, MAX_POINTS)
    rising.points.slice(0, MAX_POINTS).forEach(({ x, y, size, force }, i) => uniforms.uPoints.set([x * uHalf[0], y * uHalf[1], size, force], i * 4))

    if (title) {
      title.advance(delta)
      if (!drawn && title.isDrawn()) { drawn = true; onTitleDrawn() }
      if (title.isDone()) { title.dispose(); title = undefined }
    }
    camera.x = damp(camera.x, rising.driftX * 0.5, 1.5, delta)
    camera.y = damp(camera.y, rising.driftY * 0.3, 1.5, delta)
    uniforms.uView = lookAtCentre(camera.x, camera.y, CAMERA_DISTANCE)
    render()
  }
  requestAnimationFrame(animate)
  // 0 to 1: dims the pigment behind the ranking list
  return { setCalm: (value: number) => { calm = value } }
}
