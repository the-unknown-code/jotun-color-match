// Ported from jotun-applicator2027-invitation (src/video.ts, the ?video mode): soft lights
// that rise through the gold by themselves. Tuned in settings.json (video).
import settings from './settings.json'

const START = 1.2 // seconds of calm first, while the title is forming

const random = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 11.7) * 43758.5453
  return x - Math.floor(x)
}
const vary = (amount: number, seed: number) => 1 + (random(seed) * 2 - 1) * amount

export type Rising = { points: { x: number; y: number; size: number; force: number }[]; driftX: number; driftY: number }
type Light = { round: number; wait: number; height: number; time: number }

export function createRise() {
  const lights: Light[] = []
  let clock = 0

  return (delta: number): Rising => {
    clock += delta
    const { points, speed, speedVariation, size, sizeVariation, delay, trail, sway } = settings.video
    const wide = Math.min(1.7, Math.max(1, Math.sqrt(window.innerWidth / window.innerHeight / 0.6)))

    while (lights.length < points) {
      const index = lights.length
      const crossing = 1.3 / Math.max(speed, 0.01)
      const turn = (index / points) * (crossing + delay) * 0.75 + random(index)
      lights.push({ round: 0, height: 0, time: 0, wait: START + turn })
    }
    lights.length = points

    const shown = lights.map((light, index) => {
      const seed = index * 13.37 + light.round * 7.91
      if (light.wait > 0) {
        light.wait -= delta
        return { x: 0, y: -9, size: 1, force: 0 }
      }
      const large = size * vary(sizeVariation, seed + 1) * wide
      const pace = speed * vary(speedVariation, seed + 2) * (1.15 - 0.15 * Math.min(large, 2))
      light.time += delta
      light.height += delta * pace
      const y = -1 - large * 0.45 + light.height * 2
      if (y > 1 + large * 0.45 * (0.6 + trail)) {
        light.round++
        light.height = light.time = 0
        light.wait = delay * (0.4 + 1.2 * random(seed + 3))
      }
      const place = (index * 0.618 + light.round * 0.382 + random(seed + 4) * 0.12) % 1
      const drift = sway * Math.sin(light.time * (0.35 + 0.3 * random(seed + 5)) + random(seed + 6) * 6.28)
      return { x: (place * 2 - 1) * 0.92 + drift, y, size: large, force: 0.75 + 0.45 * random(seed + 7) }
    })

    return { points: shown, driftX: 0.6 * Math.sin(clock * 0.17), driftY: 0.5 * Math.sin(clock * 0.13 + 1) }
  }
}
