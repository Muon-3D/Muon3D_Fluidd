import { WORDMARK } from './wordmark'

/**
 * What is printed on the plate, to be read from above: straightened from a photo of a real one, millimetres on its 200 by
 * 180, x from the left, z from the back.
 */
export const PLATE = { across: 200, deep: 180 }
/** Words: from where to where across, the middle of the line, and how high the capitals are. */
export const WORDS: ReadonlyArray<{ text: string, x: [number, number], z: number, high: number }> = [
  { text: 'OPTITHERM V1', x: [24, 46], z: 4.2, high: 2 },
  { text: 'MUON3D M1', x: [56, 74], z: 4.2, high: 2 },
  { text: 'SAFETY GLASS', x: [123, 147], z: 4.2, high: 2 },
  { text: 'PEI COATED', x: [156, 174], z: 4.2, high: 2 },
  { text: 'CAUTION', x: [90.2, 109.2], z: 170.8, high: 2.3 },
  { text: 'Hot Surface', x: [90.2, 109.2], z: 174.7, high: 2 },
  { text: 'PLA - ASA', x: [18, 36.5], z: 175, high: 2.3 },
  { text: 'PETG', x: [40, 50], z: 175, high: 2.3 },
  { text: 'MAX TEMP - 110°C', x: [150, 182], z: 173.6, high: 2.3 }
]
/** The name in the middle of the plate. */
export const NAME = { x: [56, 145] as [number, number], z: [80, 92.5] as [number, number] }
/** The heat sign: its triangle's box. */
export const SIGN = { x: [90, 109] as [number, number], z: [150.5, 168] as [number, number] }
const INK = '#0b0d0d'

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/**
 * A triangle with round corners, point up, three waves in it and a line under them, in a box `wide` by `high` about its
 * middle; what is a line in it is `line` thick. For the plate and, in its own size, for the toolhead's shader (glsl.ts).
 */
function heatSign (pen: Pen, wide: number, high: number, line: number) {
  pen.lineWidth = line
  pen.lineJoin = pen.lineCap = 'round'
  const [w, h] = [wide / 2 - line / 2, high / 2 - line / 2]
  const round = 1.5
  pen.beginPath()
  pen.moveTo(0, h)
  pen.arcTo(-w, h, 0, -h, round)
  pen.arcTo(0, -h, w, h, round * 0.8)
  pen.arcTo(w, h, 0, h, round)
  pen.closePath()
  pen.stroke()
  pen.beginPath()
  for (const x of [-0.13, 0, 0.13].map(k => k * wide)) {
    pen.moveTo(x - 0.3, h * 0.50)
    pen.bezierCurveTo(x + 1.5, h * 0.28, x - 1.7, h * 0.10, x + 0.3, -h * 0.16)
  }
  pen.moveTo(-wide * 0.27, h * 0.72)
  pen.lineTo(wide * 0.27, h * 0.72)
  pen.stroke()
}

/** Paints it all on a clear sheet of `size` by `size` points. */
export function paintPlate (pen: Pen, size: number): void {
  const [mx, mz] = [size / PLATE.across, size / PLATE.deep]
  const plain = () => pen.setTransform(mx, 0, 0, mz, 0, 0)
  plain()
  pen.clearRect(0, 0, PLATE.across, PLATE.deep)
  const bar = (x: number, z: number, w: number, d: number, fill: string, round = 0.8) => {
    pen.fillStyle = fill
    pen.beginPath()
    pen.moveTo(x + round, z)
    pen.arcTo(x + w, z, x + w, z + d, round)
    pen.arcTo(x + w, z + d, x, z + d, round)
    pen.arcTo(x, z + d, x, z, round)
    pen.arcTo(x, z, x + w, z, round)
    pen.fill()
  }
  // The heater's two bars, the light strip at the back, and the ribbon that comes out of the clip.
  bar(2.4, 9, 4.4, 166, 'rgba(178,184,180,0.92)')
  bar(193.2, 9, 4.4, 166, 'rgba(178,184,180,0.92)')
  bar(8, 1.5, 184, 5.4, 'rgba(236,234,222,0.94)', 1.6)
  bar(98.2, 20, 3.5, 26, '#b98a2c')
  bar(99.5, 20, 0.9, 25, '#e9c46a', 0.3)

  pen.fillStyle = INK
  const k = (NAME.x[1] - NAME.x[0]) / 922
  pen.setTransform(k * mx, 0, 0, k * mz, (NAME.x[0] - 51 * k) * mx, ((NAME.z[0] + NAME.z[1]) / 2 - 512 * k) * mz)
  pen.fill(new Path2D(WORDMARK))

  plain()
  // The four marks by which one sees which way round it lies.
  pen.beginPath()
  pen.arc(10, 9, 3.1, 0, Math.PI * 2)
  pen.fill()
  pen.fillRect(187.2, 3.2, 5.6, 5.6)
  pen.beginPath()
  pen.moveTo(9, 166.6)
  pen.lineTo(12.9, 173.2)
  pen.lineTo(5.1, 173.2)
  pen.fill()
  pen.fillRect(188, 167.4, 6, 2.2)
  pen.fillRect(189.9, 165.5, 2.2, 6)

  pen.strokeStyle = INK
  pen.setTransform(mx, 0, 0, mz, (SIGN.x[0] + SIGN.x[1]) / 2 * mx, (SIGN.z[0] + SIGN.z[1]) / 2 * mz)
  heatSign(pen, SIGN.x[1] - SIGN.x[0], SIGN.z[1] - SIGN.z[0], 0.75)

  pen.textAlign = 'left'
  pen.textBaseline = 'alphabetic'
  pen.font = '600 20px "Avenir Next", Montserrat, "Century Gothic", "Segoe UI", Helvetica, Arial, sans-serif'
  for (const { text, x, z, high } of WORDS) {
    // As wide as on the plate, whatever this computer has for a font; a capital is about 0.71 of a font's size.
    const wide = (x[1] - x[0]) / Math.max(1, pen.measureText(text).width)
    const tall = high / (20 * 0.71)
    pen.setTransform(wide * mx, 0, 0, tall * mz, x[0] * mx, (z + high / 2) * mz)
    pen.fillText(text, 0, 0)
  }
}
