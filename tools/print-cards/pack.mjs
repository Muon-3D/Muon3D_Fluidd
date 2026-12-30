// Trim and register the turn strips and shadow maps in one atlas, and write the slicer's paths beside it.
// Pixels stay on the studio camera's grid. Every source rect has a clear gutter.
import { readFileSync, writeFileSync } from 'node:fs'
import { png } from './png.mjs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { slice } from './slice.mjs'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const W = 352; const H = 272; const N = W * H
const parts = []; const samples = new Map()
const sprites = { bracket: [], rabbit: [], vase: [], floor: {} }

function crop (file, shade = false, soft = false) {
  const rect = []
  const data = readFileSync('.work/pieces/' + file + '.raw')
  assert.equal(data.length, 5 * N)
  if (soft) {
    // The same contact, from farther above the table. Only this mask is
    // blurred. The browser never blurs or reads pixels while animating.
    const raw = data.subarray(4 * N)
    for (const axis of [1, W, 1, W, 1, W]) {
      const prev = Buffer.from(raw)
      for (let iy = 11; iy < H - 11; iy++) {
        for (let ix = 11; ix < W - 11; ix++) {
          const j = iy * W + ix
          let value = 0
          for (let delta = -10; delta <= 10; delta++)value += prev[j + axis * delta]
          raw[j] = Math.round(value / 21)
        }
      }
    }
  }
  const step = shade ? 2 : 1; const w = W / step; const h = H / step
  const grid = new Int32Array(w * h)
  let l = w; let r = 0; let t = h; let b = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const src = (y * W + x) * step
      let key = 0
      if (shade) {
        const i = 4 * N + src
        const a = (data[i] + data[i + 1] + data[i + W] + data[i + W + 1]) / 4
        key = -Math.round(Math.sqrt(a / 223) * 22)
      } else {
        const i = 4 * src
        const a = data[i + 3]
        if (a < 7) continue
        const red = data[i]; const green = data[i + 1]; const blue = data[i + 2]
        key = 1 + (red >> 2) + ((green >> 2) << 6) + ((blue >> 2) << 12) + ((a >> 2) << 18)
        let sample = samples.get(key)
        if (!sample) {
          sample = { key, n: 0, q: [0, 0, 0, 0] }
          samples.set(key, sample)
        }
        sample.n++
        const k = a / 255
        sample.q[0] += red * k
        sample.q[1] += green * k
        sample.q[2] += blue * k
        sample.q[3] += a
      }
      if (!key) continue
      grid[y * w + x] = key
      l = Math.min(l, x); r = Math.max(r, x)
      t = Math.min(t, y); b = Math.max(b, y)
    }
  }
  assert.ok(t > 0 && b < h - 1 && l > 0 && r < w - 1 && l <= r && t <= b, 'Cropped or empty source ' + file + ' ' + [l, t, r, b])
  parts.push({ rect, grid, w, l, t, b, r, shade })
  return rect
}
for (const [id, n] of Object.entries({ bracket: 24, rabbit: 24, vase: 16, plate: 1, mesh: 1 })) {
  for (let i = 0; i < n; i++) {
    const file = id + '-' + String(i).padStart(2, '0')
    if (id === 'plate' || id === 'mesh')sprites[id] = crop(file)
    else sprites[id].push(crop(file))
    if (!i && id !== 'mesh')sprites.floor[id] = crop(file, true)
  }
}
sprites.floor.air = crop('bracket-00', true, true)

// Split the colour cloud along the largest variance. Refinement uses
// premultiplied RGB so fringes stay clean on white as well as dark grey.
const colours = [...samples.values()]
for (const c of colours)c.q = c.q.map(v => v / c.n)
function average (group) {
  const sum = [0, 0, 0, 0]; const sq = [0, 0, 0, 0]
  let count = 0
  for (const { n, q } of group) {
    count += n
    for (let c = 0; c < 4; c++) {
      sum[c] += q[c] * n
      sq[c] += q[c] * q[c] * n
    }
  }
  const mean = sum.map(v => v / count)
  const variance = sq.map((v, c) => (v - mean[c] * mean[c] * count) * (c === 3 ? 1.9 : 1))
  const error = Math.max(...variance)
  return { mean, error, component: variance.indexOf(error), group }
}
function cluster (data, target) {
  const buckets = [average(data)]
  while (buckets.length < target) {
    buckets.sort((a, b) => b.error - a.error)
    const { mean, component: k, group } = buckets.shift()
    const left = []; const right = []
    for (const c of group)(c.q[k] < mean[k] ? left : right).push(c)
    assert.ok(left.length && right.length)
    buckets.push(average(left), average(right))
  }
  for (let it = 0; it < 7; it++) {
    const sums = buckets.map(() => [])
    for (const c of data) {
      const q = c.q
      let best = Infinity; let which = -1
      for (let i = 0; i < buckets.length; i++) {
        const a = buckets[i].mean
        const dist = (q[0] - a[0]) ** 2 + (q[1] - a[1]) ** 2 + (q[2] - a[2]) ** 2 + 1.7 * (q[3] - a[3]) ** 2
        if (dist < best) { best = dist; which = i }
      }
      sums[which].push(c)
    }
    for (let i = 0; i < buckets.length; i++) if (sums[i].length)buckets[i] = average(sums[i])
  }
  return buckets
}
const surfaces = colours.filter(p => p.q[3] > 252)
const edges = colours.filter(p => p.q[3] <= 252)
const palette = Array.from({ length: 23 }, (_, i) => [2, 9, 12, Math.max(0, Math.round(223 * (i / 22) ** 2))])
for (const { mean, group } of [...cluster(edges, 57), ...cluster(surfaces, 176)]) {
  for (const c of group)c.index = palette.length
  palette.push(mean.map((v, i) => Math.min(255, Math.round(i === 3 ? v : v * 255 / mean[3]))))
}
assert.equal(palette.length, 256)

// The three turn strips are kept in frame order. Leave 2 clear texels
// between crops, including the shadow masks.
const width = 1536
let x = 1; let y = 1; let row = 0
const ordered = [...parts.filter(p => !p.shade), ...parts.filter(p => p.shade)]
for (const p of ordered) {
  const { l, t, r, b, rect, shade } = p; const unit = shade ? 1 : 2
  const w = r - l + 1; const h = b - t + 1
  if (x + w + 1 > width) { x = 1; y += row + 2; row = 0 }
  rect.push(x, y, w, h, l - 88 * unit, t - 103 * unit)
  x += w + 2; row = Math.max(row, h)
}
const height = y + row + 1
const pixels = Buffer.alloc(width * height)
for (const { grid, w, l, t, rect } of parts) {
  const [x, y, pw, ph] = rect
  for (let j = 0; j < ph; j++) {
    for (let i = 0; i < pw; i++) {
      const key = grid[(t + j) * w + l + i]
      pixels[(y + j) * width + x + i] = key <= 0 ? -key : samples.get(key).index
    }
  }
}
const image = png(width, height, pixels, palette)
const out = '../../src/components/printers/cards/'
writeFileSync(out + 'print-cards-atlas.png', image)
writeFileSync(out + 'pieces.json', JSON.stringify({ sprites, slicing: slice() }) + '\n')
console.log(parts.length + ' pieces, ' + width + ' x ' + height + ', atlas ' + image.length + ' bytes')
