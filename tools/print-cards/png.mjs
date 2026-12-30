// Write non-interlaced indexed or RGBA PNGs using only the Node standard library.
import { crc32, deflateSync } from 'node:zlib'
const int = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
function chunk (type, ...data) {
  const b = Buffer.concat([Buffer.from(type), ...data])
  return Buffer.concat([int(b.length - 4), b, int(crc32(b))])
}
export function png (width, height, pixels, palette) {
  const data = [Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', int(width), int(height), Buffer.from([8, palette ? 3 : 6, 0, 0, 0]))]
  if (palette) {
    data.push(chunk('PLTE', Buffer.from(palette.flatMap(c => c.slice(0, 3)))))
    data.push(chunk('tRNS', Buffer.from(palette.map(c => c[3]))))
  }
  const stride = width * (palette ? 1 : 4)
  const lines = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++)pixels.copy(lines, 1 + y * (stride + 1), y * stride, (y + 1) * stride)
  data.push(chunk('IDAT', deflateSync(lines, { level: 9 })), chunk('IEND'))
  return Buffer.concat(data)
}
