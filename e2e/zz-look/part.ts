/**
 * The print the look pictures show: a fluted shade, two walls, 0.3 mm layers, written as G-code the way a slicer does.
 * Both views (today's and the new one) get the same file, at the same place in it.
 */
export interface Part { gcode: string, size: number, layers: number, at (share: number): PartPlace, run (share: number, mm: number): PartPlace }
export interface PartPlace { filePosition: number, x: number, y: number, z: number, layer: number }

export function makePart ({ height = 96, layer = 0.3, points = 176 } = {}): Part {
  const layers = Math.round(height / layer)
  const lines: string[] = ['; made for the look pictures', 'G90', 'M83', 'G92 E0']
  const places: Array<{ at: number, x: number, y: number, z: number, layer: number }> = []
  let size = lines.join('\n').length + 1
  const push = (l: string) => { lines.push(l); size += l.length + 1 }
  const r = (a: number, t: number) => {
    const deep = Math.exp(-3.2 * t * t) * (1 - t ** 4)
    return (50 + (15 * Math.cos(9 * a + 0.5 * Math.sin(2 * a)) + 4 * Math.cos(2 * a + 1)) * (0.25 + 0.75 * deep)) * (1 - 0.18 * Math.sin(Math.min(1, t * 1.35) * Math.PI) + 0.12 * t * t)
  }
  for (let j = 0; j < layers; j++) {
    const z = (j + 1) * layer
    push(`;LAYER:${j}`)
    push(`G1 Z${z.toFixed(2)} F600`)
    for (const wall of [0.45, 0]) {
      for (let i = 0; i <= points; i++) {
        const a = (i / points) * Math.PI * 2
        const d = r(a, j / layers) - wall
        const x = 100 + Math.cos(a) * d
        const y = 92 + Math.sin(a) * d
        places.push({ at: size, x, y, z, layer: j + 1 })
        push(i ? `G1 X${x.toFixed(2)} Y${y.toFixed(2)} E0.0500` : `G0 X${x.toFixed(2)} Y${y.toFixed(2)} F9000`)
      }
    }
  }
  return {
    gcode: lines.join('\n') + '\n',
    size,
    layers,
    at (share) {
      const p = places[Math.min(places.length - 1, Math.floor(share * places.length))]
      return { filePosition: p.at, x: p.x, y: p.y, z: p.z, layer: p.layer }
    },
    /** Where the head is `mm` of line after that place, between two points of the file. */
    run (share, mm) {
      let i = Math.min(places.length - 2, Math.floor(share * places.length))
      let left = mm
      for (; i < places.length - 2; i++) {
        const long = Math.hypot(places[i + 1].x - places[i].x, places[i + 1].y - places[i].y)
        if (left <= long) {
          const t = long ? left / long : 0
          const [p, q] = [places[i], places[i + 1]]
          return { filePosition: q.at, x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: q.z, layer: q.layer }
        }
        left -= long
      }
      const p = places[places.length - 1]
      return { filePosition: p.at, x: p.x, y: p.y, z: p.z, layer: p.layer }
    }
  }
}
