import meta from '@/assets/setup/meta.json'

export type View = keyof typeof meta.still
export type Film = Exclude<keyof typeof meta.film, 'wave'>
export type Arrow = 'turn' | 'press' | 'none'
export type Display = 'idle' | 'dark' | 'gate' | 'expired' | 'code' | 'hotspot' | 'press' | 'joining' | 'joined' | 'name' | 'ready'

const route: View[] = ['find', 'search', 'found', 'code', 'wifi', 'pass', 'join', 'joined', 'name', 'account', 'ready']

export function nextFilm (from: View, to?: View): Film | null {
  const index = route.indexOf(from)
  const next = route[index + 1]
  if (index < 0 || !next || (to && to !== next)) return null
  return next === 'ready' ? 'finish' : `${from}-${next}` as Film
}

// Average opposite edges for a flat affine projection. Safari misplaces a 3D transform here.
export function screenMatrix (quad: number[][]): string {
  const axis = (i: number) => {
    const [a, b, c, d] = quad.map(point => point[i] * 1600)
    return [(b - a + c - d) / 960, (d - a + c - b) / 960, (3 * a + b - c + d) / 4]
  }
  const [a, c, x] = axis(0)
  const [b, d, y] = axis(1)
  return `matrix(${a},${b},${c},${d},${x},${y})`
}

export function ringPath (view: View): string {
  const { ring, hidden = [] }: { ring: number[][], hidden?: number[] } = meta.still[view]
  let path = ''
  let pen = false
  for (let i = 24; i <= 120; i++) {
    const index = i % 96
    if (!hidden[index]) {
      const [x, y] = ring[index]
      path += `${pen ? 'L' : 'M'}${(x * 1600).toFixed(1)} ${(y * 1600).toFixed(1)}`
    }
    pen = !hidden[index]
  }
  return path
}

export interface Box { x: number, y: number, size: number }
interface Layout {
  width: number
  height: number
  panel: number
  beside?: boolean
  light?: boolean
  ring?: boolean
  characters?: boolean
}

export function stageBox (view: View, { width, height, panel, light, ring, characters, beside }: Layout): Box {
  const desktop = width >= 900 && width > height
  const scale = Math.min(width / 1440, height / 900, 1.25)
  const top = height < 700 ? 66 : 86
  const free = Math.max(0, height - panel - 6 - top)
  const mid = top + free / 2
  const left = Math.min(width * 430 / 1440, (width - 360 - width * 0.07) / 2)
  const { quad, box: [x0, y0, x1, y1] } = meta.still[view]
  if (view === 'code' || view === 'knob') {
    const knob = view === 'knob'
    const [a, b, c] = quad
    if (beside && knob) {
      // Centre the small landscape crop between the display and the knob.
      const size = Math.min(width / 0.46, height / 0.44)
      return { x: (width - size) / 2, y: height / 2 - 0.49 * size, size }
    }
    const diameter = desktop
      ? Math.min(characters ? 400 : 370, width * 0.35, height * 0.55)
      : Math.min(width * 0.56, free * (knob ? 0.56 : 0.76))
    const size = diameter / Math.hypot(b[0] - a[0], b[1] - a[1])
    const cx = desktop ? width * 376 / 1440 : width / 2
    const cy = desktop ? height / 2 - (knob ? 70 : 20) * scale : top + free * (knob ? 0.38 : 0.46)
    return { x: cx - (a[0] + c[0]) * size / 2, y: cy - (a[1] + c[1]) * size / 2, size }
  }
  if (view === 'pass') {
    const size = desktop ? 1000 * scale : 1.3 * Math.min(width, free)
    return { x: (desktop ? left : width / 2) - size / 2, y: (desktop ? height / 2 + 5 * scale : mid) - size / 2, size }
  }
  const ready = view === 'ready'
  const inset = ring ? 30 : 12
  const w = desktop ? (ready ? 960 : ring ? 604 : 740) * scale : width - 2 * inset
  const h = desktop
    ? ready ? Math.min((light ? 490 : 536) * scale, height - panel - 58) : (ring ? 710 : 732) * scale
    : free - 8
  const size = Math.max(0, Math.min(w / (x1 - x0), h / (y1 - y0)))
  const cx = desktop && !ready ? left : width / 2
  const cy = !desktop ? mid + 2 : ready ? (light ? 40 : 30) * scale + h / 2 : height / 2 - (ring ? 5 * scale : 0)
  return { x: cx - (x0 + x1) * size / 2, y: cy - (y0 + y1) * size / 2, size }
}

// Match the baked travel curve to the video clock, including after a dropped frame.
export function travel (fraction: number): number {
  if (fraction <= 0) return 0
  if (fraction >= 1) return 1
  let low = 0
  let high = 1
  for (let i = 0; i < 16; i++) {
    const t = (low + high) / 2
    const x = 3 * t * (1 - t) * (0.62 * (1 - t) + 0.18 * t) + t ** 3
    if (x < fraction) low = t
    else high = t
  }
  return low * low * (3 - 2 * low)
}
