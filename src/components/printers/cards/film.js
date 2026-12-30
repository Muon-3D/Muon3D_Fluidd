// The pictures on the four cards and what moves in them. The only clock input is
// elapsed time. Pieces and paths come from tools/print-cards/; `make` gives a
// canvas for a prepared picture.
export function createFilm (atlas, sprites, slicing, make) {
  const clamp = x => Math.min(1, Math.max(0, x))
  const mix = (a, b, t) => a + (b - a) * t
  function ease (a, b, t) {
    const u = clamp((t - a) / (b - a))
    return u * u * (3 - 2 * u)
  }
  const swell = (t, a, b, c, d) => ease(a, b, t) * (1 - ease(c, d, t))
  // One journey, Discovered: picked up, drawn, sliced, filed.
  const journey = { slice: 3140, leave: 4700, arrive: 5780, end: 7040 }
  const solos = [1660, 1200, 1300, 1780]
  const duration = (solo = -1) => solo < 0 ? journey.end : solos[solo]
  const idle = () => [
    { turn: 0, rabbit: 0, vase: 0, lift: 0, alpha: 1 },
    { ink: 1, fill: 0.54, ghost: 0, nod: 0, alpha: 1 },
    { p: 0, from: 'rest', alpha: 1 },
    { spread: 1, fan: 0, open: 0, alpha: 1, sides: 1 }
  ]

  function table (v, t, solo) {
    v.vase = swell(t, 0.01, 0.49, 0.54, 0.99)
    v.rabbit = swell(t, 0.06, 0.52, 0.57, 0.95)
    v.turn = swell(t, 0, 0.405, 0.47, 0.88)
    v.lift = solo ? swell(t, 0.08, 0.47, 0.58, 1) : ease(0.14, 0.89, t)
  }
  function sketch (v, t) {
    if (t < 0.104) {
      v.alpha = 1 - ease(0, 0.104, t)
      return
    }
    v.ink = ease(0.11, 0.56, t)
    // One diagonal front, which stops on the resting edge.
    v.fill = 0.54 * ease(0.44, 0.97, t)
  }
  function pose (t, solo = -1) {
    const views = idle(); const [find, draw, cut, files] = views
    const result = { views, flight: null, emphasis: [1, 1, 1, 1] }
    const end = duration(solo)
    if (t <= 0 || t >= end) return result
    if (solo >= 0) {
      const u = t / end
      if (solo === 0)table(find, u, true)
      if (solo === 1)sketch(draw, u)
      if (solo === 2)cut.p = u
      if (solo === 3) {
        files.fan = swell(u, 0, 0.43, 0.54, 1)
        files.open = swell(u, 0.12, 0.5, 0.61, 0.9)
        files.spread = 1 - 0.13 * swell(u, 0, 0.13, 0.16, 0.39)
      }
      return result
    }
    function pass (from, to, a, b, form = 'solid') {
      if (t >= a && t < b)result.flight = { from, to, p: ease(a, b, t), form }
    }
    const { slice, leave, arrive } = journey
    // The part is picked up, lands in Design, is rebuilt there and goes on.
    const pick = 1100; const land = 1810; const on = 2380
    // Let the other exhibits recede. Never dim the labels, card surface
    // or either view of an object while it is passing between two tiles.
    const dim = 0.44 * swell(t, 0, 570, arrive + 210, end)
    result.emphasis[0] = 1 - dim * ease(land, land + 550, t)
    result.emphasis[1] = 1 - dim * ease(slice, slice + 570, t)
    result.emphasis[2] = 1 - dim * (1 - ease(on - 450, on, t) + ease(arrive, arrive + 640, t))
    result.emphasis[3] = 1 - dim * (1 - ease(leave - 520, leave, t))
    if (t < pick)table(find, t / pick, false)
    else find.alpha = ease(arrive - 120, end, t)
    pass(0, 1, pick, land)
    pass(1, 2, on, slice)
    draw.nod = swell(t, pick - 50, 1400, 1480, land)
    // Design answers. Its drawing empties as the part comes, the part
    // settles into its own lines, and the diagonal front fills it again.
    if (t < land) {
      draw.fill *= 1 - ease(pick - 50, 1500, t)
      draw.alpha = 1 - 0.78 * swell(t, pick - 60, 1450, 1550, land)
    } else if (t < on) {
      draw.ghost = 1 - ease(land, land + 140, t)
      draw.fill = ease(land + 90, on - 40, t)
    } else {
      draw.alpha = ease(2650, 3250, t)
      draw.fill *= ease(2800, 3450, t)
    }
    if (t < slice) cut.alpha = 1 - ease(slice - 1340, slice - 520, t)
    else if (t < leave) { cut.p = (t - slice) / (leave - slice); cut.from = 'solid' } else cut.alpha = ease(arrive + 170, end - 40, t)
    if (t < arrive)files.sides = files.alpha = 1 - ease(leave - 720, leave - 70, t)
    pass(2, 3, leave, arrive, 'sliced')
    if (t >= arrive) files.spread = ease(arrive, end - 100, t)
    return result
  }

  // All models use the same reference plane as the 320 × 132 studio.
  // Cells come from actual tile rects (including any subpixel gaps).
  function cell ({ left, top, width, height, copy }, device) {
    const phone = device <= 760; const tablet = !phone && device < 1120
    const unit = tablet ? 252 / 320 : phone ? Math.min(0.96 * width, 160) / 320 : Math.min(width, 320) / 320
    const cx = tablet ? width / 2 : width - 88 * unit
    const cy = tablet ? 66 * unit : height / 2
    return { left, top, width, height, unit, cx, cy, tablet, phone, copy }
  }
  // [horizontal offset, floor, scale] in the above camera. Centre of mass
  // sits 33.5 units above the projected origin of the unscaled solid.
  const origins = [[-7, 85, 0.75], [-3, 100, 1], [0, 92, 0.80], [0, 87, 0.51]]
  function endpoint (c, i) {
    const [dx, floor, k] = origins[i]
    return { x: c.left + c.cx + dx * c.unit, y: c.top + c.cy + (floor - 66 - 33.5 * k) * c.unit, scale: k * c.unit }
  }
  function transfer ({ from, to, p, form }, cells) {
    const a = cells[from]; const b = cells[to]; const start = endpoint(a, from); const end = endpoint(b, to)
    const x = mix(start.x, end.x, p)
    const wrap = a.phone && Math.abs(a.top - b.top) > 1
    const copy = wrap ? 1 : Math.max(from, to)
    const right = cells[copy]; const A = from === copy ? start : end; const B = from === copy ? end : start
    // Reserve the actual live title, including a wrapped Library subtitle.
    // Shrink into the clear lane before reaching it, not at a fixed time.
    const h = right.height; const u = right.unit; const pad = right.phone ? 3 : 6; const gap = 4
    const box = right.copy || (right.phone
      ? { left: 12, right: 76, top: 24.25, bottom: 41.75 }
      : { left: 22, right: 130, top: copy === 3 ? 34 : 43, bottom: copy === 3 ? 98 : 89 })
    const room = (h - 2 * pad - gap - (box.bottom - box.top)) / 108
    const k = right.tablet ? 0.8 * u : Math.min((wrap ? 0.706 : 0.57) * u, Math.max(0.3 * u, room))
    const enter = right.left + box.left - 52 * k - gap
    const clear = right.left + box.right + 47 * k + gap
    const atLabel = 1 - ease(Math.min(clear, A.x - 1), A.x, x)
    let arch = right.tablet ? swell(p, 0, 0.32, 0.68, 1) : ease(B.x, enter, x) * atLabel
    let y, shift, scale
    if (wrap) {
      // On 2 × 2 the common corner, not the rectangular midpoint of the
      // artwork, is the hand-off. Follow the bottom of Design into Slice.
      const left = cells[2]
      const X = (right.left + left.left + left.width) / 2; const Y = (right.top + right.height + left.top) / 2
      const corner = ease(X + 38, X, x); const down = ease(X, B.x, x)
      const lane = h - pad - 54 * k
      y = mix(mix(A.y, right.top + lane, atLabel), Y, corner)
      y = mix(y, B.y, down)
      arch = atLabel * (1 - down)
      scale = mix(mix(mix(A.scale, k, atLabel), 0.96 * u, corner), B.scale, down)
      shift = -Math.max(0, box.bottom + gap + 54 * k - lane) * ease(0, 0.8, arch)
    } else {
      const lane = a.tablet ? a.cy - 6 : pad + 54 * k
      y = mix(mix(start.y, end.y, p), a.top + lane, arch)
      scale = mix(mix(start.scale, end.scale, p), k, arch)
      shift = a.tablet ? 0 : Math.max(0, lane + 54 * k + gap - box.top) * ease(0, 0.8, arch)
    }
    const lift = clamp(arch + (from === 0 ? 1 - ease(0, 0.3, p) : 0))
    return { x, y, scale, copy, shift, form, lift }
  }

  // All atlas rectangles are registered to the projected foot, including
  // the lower-resolution contact shadows. Moving a part never moves a card.
  let g, light
  function stamp (rect, x, y, scale = 1, opacity = 1, shadow = false) {
    if (opacity <= 0) return
    const [sx, sy, w, h, dx, dy] = rect; const k = scale / (shadow ? 1 : 2)
    const old = g.globalAlpha
    if (opacity < 1)g.globalAlpha = old * opacity
    g.drawImage(atlas, sx, sy, w, h, x + k * dx, y + k * dy, w * k, h * k)
    if (opacity < 1)g.globalAlpha = old
  }
  const shade = (map, x, y, s, a = 1) => stamp(map, x, y, s, a * (light ? 0.66 : 1), true)
  const full = sprites.bracket[0]
  function discover (v) {
    const { rabbit, vase, turn, lift, alpha } = v
    const frame = (name, t) => sprites[name][Math.round(t * (sprites[name].length - 1))]
    const left = -49 - 2 * vase; const right = 51 + 2 * rabbit
    shade(sprites.floor.vase, left, 82, 1.04)
    shade(sprites.floor.rabbit, right, 83, 1.19)
    stamp(frame('vase', vase), left, 82, 1.04)
    stamp(frame('rabbit', rabbit), right, 83, 1.19)
    const k = Math.round(turn * (sprites.bracket.length - 1))
    const body = sprites.bracket[k]
    const x = -7 + 5 * turn
    shade(sprites.floor.bracket, x, 106, 0.75, alpha * (1 - lift))
    shade(sprites.floor.air, x, 106, 0.73, alpha * 0.58 * lift)
    stamp(body, x, 106 - 21 * lift, 0.75 * (k ? 1.9 / 1.36 : 1), alpha)
  }

  // Project the 40 × 40 bracket with the studio's orthographic camera.
  const cos = Math.cos; const sin = Math.sin; const pi = Math.PI
  const C = cos(-0.63); const S = sin(-0.63); const E = 26 * pi / 180
  const project = (x, y, z) => [1.9 * (x * C - y * S), -1.9 * ((x * S + y * C) * sin(E) + z * cos(E))]
  const arc = (point, a = 0, b = 2 * pi, n = 36) => Array.from({ length: n + 1 }, (_, i) => point(mix(a, b, i / n)))
  const face = (x, z, d = 11.4) => project(x, d, z)
  const foot = (x, y, z = 5.6) => project(x, y, z)
  const elbow = (x, r) => arc(a => project(x, 7 + r * sin(a), 10 - r * cos(a)), 0, pi / 2, 9)
  const bore = (d = 11.4) => arc(a => face(8 * cos(a), 25.9 + 8 * sin(a), d))
  const mount = (x, z = 5.6) => arc(a => foot(x + 3.75 * cos(a), -7.2 + 3.75 * sin(a), z))
  function upright (d) {
    return [face(-20, 10, d),
      ...arc(a => face(-12 + 8 * cos(a), 32 + 8 * sin(a), d), pi, pi / 2, 9),
      ...arc(a => face(12 + 8 * cos(a), 32 + 8 * sin(a), d), pi / 2, 0, 9), face(20, 10, d)]
  }
  function sole (z) {
    return [foot(-20, 7, z),
      ...arc(a => foot(-14 + 6 * cos(a), -11 + 6 * sin(a), z), pi, 1.5 * pi, 8),
      ...arc(a => foot(14 + 6 * cos(a), -11 + 6 * sin(a), z), 1.5 * pi, 2 * pi, 8), foot(20, 7, z)]
  }
  function chain (paths) {
    let length = 0
    const lines = paths.map(points => points.map(([x, y], i) => {
      if (i)length += Math.hypot(x - points[i - 1][0], y - points[i - 1][1])
      return [x, y, length]
    }))
    return { lines, length }
  }
  const outline = chain([sole(5.6), elbow(20, 4.4), upright(11.4).reverse(), elbow(-20, 4.4).reverse(),
    mount(-10), mount(10), bore(), sole(0), elbow(20, 10), upright(17).slice(6).reverse(),
    [face(20, 10), face(20, 10, 17)], [foot(14, -17, 0), foot(14, -17, 5.6)],
    [foot(-14, -17, 0), foot(-14, -17, 5.6)], [face(12, 40), face(12, 40, 17)]])
  const hidden = chain([bore(17), mount(-10, 0), mount(10, 0), elbow(-20, 10), upright(17).slice(0, 7),
    [foot(-20, 7), foot(20, 7)], [face(-20, 10), face(20, 10)]])
  const axes = chain([[face(-13, 25.9), face(13, 25.9)], [face(0, 12), face(0, 39)],
    [face(-30, 40, 17), face(26, 40, 17)], [foot(27, -17, 0), foot(-13, -17, 0)],
    [foot(20, -24, 0), foot(20, 21, 0)]])
  // Stroke numerals, dimension extensions and the leader to the bore.
  const top = face(20, 40, 17)[1]; const bottom = face(20, 0, 17)[1]; const mid = (top + bottom) / 2
  const tip = face(-6, 31)
  const dim = chain([
    [tip, [-24, -68], [-32, -68]], [tip, [tip[0] - 4, tip[1] - 3.2]], [tip, [tip[0] - 5, tip[1] + 0.4]],
    [[40, top], [73, top]], [[39, bottom], [73, bottom]], [[67, top], [67, mid - 10]], [[67, bottom], [67, mid + 10]],
    [[65, top + 5], [67, top], [69, top + 5]], [[65, bottom - 5], [67, bottom], [69, bottom - 5]]
  ])
  const digits = chain([
    arc(a => [-58 + 4.25 * cos(a), -68 + 5 * sin(a)]),
    [[-63, -62.4], [-53, -73.6]], [[-50, -70.5], [-46.5, -73], [-46.5, -63]],
    [[-35.8, -73], [-39.3, -70], [-41.5, -66]], arc(a => [-38.4 + 3.2 * cos(a), -66 + 3 * sin(a)]),
    [[64, mid - 5.2], [59, mid + 2], [66, mid + 2]], [[64, mid - 5.2], [64, mid + 5.2]],
    arc(a => [71.3 + 3.1 * cos(a), mid + 5.2 * sin(a)])
  ])

  // Trace by physical distance. The point of the pen and the bright bead
  // use the same interpolation as the stroke, including around a corner.
  function trace (path, fraction) {
    const end = clamp(fraction) * path.length
    g.beginPath()
    let x, y
    for (const line of path.lines) {
      const start = line[0]
      if (end < start[2]) break
      x = start[0]; y = start[1]
      g.moveTo(x, y)
      let d = start[2]
      for (let i = 1; i < line.length; i++) {
        const p = line[i]
        if (p[2] > end) {
          const u = (end - d) / (p[2] - d)
          x = mix(x, p[0], u); y = mix(y, p[1], u)
          g.lineTo(x, y)
          return [x, y]
        }
        x = p[0]; y = p[1]; d = p[2]
        g.lineTo(x, y)
      }
    }
    return [x, y]
  }
  function ink (colour, width, alpha) {
    const a = g.globalAlpha
    g.strokeStyle = colour
    g.lineWidth = width
    g.globalAlpha = a * alpha
    g.stroke()
    g.globalAlpha = a
  }
  function spark ([x, y], r) {
    const a = g.globalAlpha
    g.fillStyle = light ? '#00877f' : '#34fff0'
    for (const [k, intensity] of [[4, 0.11], [2.1, 0.39], [1, 1]]) {
      g.beginPath()
      g.arc(x, y, r * k, 0, 2 * pi)
      g.globalAlpha = a * intensity
      if (k === 1)g.fillStyle = '#f3fffe'
      g.fill()
    }
    g.globalAlpha = a
  }
  function design (v) {
    const { alpha, nod, fill, ink: progress, ghost } = v
    if (alpha <= 0) return
    g.save()
    g.translate(-3, 100 + 5 * nod)
    g.scale(1 - 0.065 * nod, 1 - 0.065 * nod)
    g.globalAlpha = alpha
    const guide = light ? '#17665f' : '#77e5da'; const edge = light ? '#086961' : '#9afff4'
    const key = light ? '#f0ffff' : '#07383a'
    const stop = -68 + 136 * fill
    function clip (side) {
      g.beginPath()
      g.moveTo(stop - 29, -105)
      g.lineTo(stop + 29, 41)
      g.lineTo(side * 110, 41)
      g.lineTo(side * 110, -105)
      g.closePath()
      g.clip()
    }
    shade(sprites.floor.bracket, 0, 0, 1, Math.max(ghost, 0.12 * progress + 0.88 * fill))
    if (fill < 1)stamp(full, 0, 0, 1, progress * (light ? 0.13 : 0.105))
    if (fill > 0) {
      g.save()
      if (fill < 1)clip(-1)
      stamp(full, 0, 0)
      g.restore()
    }
    if (progress > 0 && fill < 1) {
      g.save()
      if (fill > 0)clip(1)
      trace(hidden, progress)
      ink(guide, 0.93, 0.36)
      const pen = trace(outline, progress)
      ink(key, 2.33, 0.66)
      ink(edge, 1.39, 1)
      if (progress < 0.99)spark(pen, 1.75)
      g.restore()
    }
    const marks = progress * (1 - ease(0.76, 0.98, fill))
    if (marks > 0) {
      g.globalAlpha = alpha * marks
      g.setLineDash([3, 2.2])
      trace(axes, progress)
      ink(key, 1.8, 0.65)
      ink(guide, 0.83, 0.96)
      g.setLineDash([])
      trace(dim, ease(0.24, 0.92, progress))
      ink(key, 2.1, 0.68)
      ink(guide, 1.03, 1)
      if (progress > 0.58) {
        trace(digits, 1)
        const a = ease(0.58, 1, progress)
        ink(key, 2.98, 0.8 * a)
        ink(guide, 1.64, a)
      }
    }
    // The part that has just landed, giving way to its lines.
    if (ghost > 0) {
      g.setLineDash([])
      g.globalAlpha = alpha * ghost
      stamp(full, 0, 0)
    }
    g.restore()
  }

  // ---- The slicer's picture of the same bracket. Paths come from the
  // build (pictures/slice.mjs); nothing is sliced in the page.
  const points = a => Array.from({ length: a.length / 2 }, (_, i) => [a[2 * i] / 10, a[2 * i + 1] / 10])
  const lines = list => list.map(points)
  const cut = slicing && {
    sides: slicing.sides.map(lines),
    skin: lines(slicing.skin),
    layers: slicing.layers.map(l => ({
      z: l.z,
      face: lines(l.face),
      holes: lines(l.holes),
      walls: chain(lines(l.walls)),
      fill: chain(lines(l.fill)),
      edge: chain(lines(l.face))
    })),
    inside: {
      edge: points(slicing.inside.edge),
      back: points(slicing.inside.back),
      cheek: points(slicing.inside.cheek),
      holes: lines(slicing.inside.holes),
      walls: lines(slicing.inside.walls),
      fill: lines(slicing.inside.fill)
    }
  }
  // At rest a small corner is opened, on the same diagonal as the Design card.
  const CORNER = -27; const LEFT = -76
  let px = 1; let ratio = 1
  const baked = new Map()
  // A prepared picture: drawn once for its size, then only copied.
  function prepared (kind, scale, paint) {
    if (!make) {
      const was = px
      g.save(); px = scale; paint(); g.restore(); px = was
      return
    }
    const [,, w, h, dx, dy] = full
    const x = dx / 2 - 3; const y = dy / 2 - 3; const W = w / 2 + 6; const H = h / 2 + 6
    const res = Math.round(scale * ratio * 50) / 50
    const key = kind + res
    let picture = baked.get(key)
    if (!picture) {
      picture = make(Math.ceil(W * res), Math.ceil(H * res))
      const outer = g; const was = px
      g = picture.getContext('2d'); px = scale
      g.lineJoin = 'round'; g.lineCap = 'round'
      g.scale(picture.width / W, picture.height / H)
      g.translate(-x, -y)
      paint()
      g = outer; px = was
      baked.set(key, picture)
    }
    g.drawImage(picture, x, y, W, H)
  }
  // Line widths in css px, never under one device pixel.
  const width = w => Math.max(w, 1 / ratio) / px
  function add (line, reverse) {
    const n = line.length
    for (let i = 0; i < n; i++) {
      const [x, y] = line[reverse ? n - 1 - i : i]
      if (i)g.lineTo(x, y); else g.moveTo(x, y)
    }
  }
  function strokes (list, colour, w) {
    g.beginPath()
    for (const line of list)add(line)
    g.strokeStyle = colour; g.lineWidth = width(w); g.stroke()
  }
  function area (outer, holes, colour) {
    g.beginPath()
    for (const line of outer)add(line)
    for (const line of holes)add(line, true)
    g.fillStyle = colour; g.fill()
  }
  // Fine layer lines on the lit part, coarser when the card is small.
  function printed (scale) {
    prepared('print', scale, () => {
      stamp(full, 0, 0)
      const step = Math.max(1, Math.ceil(2.1 / (2.85 * px)))
      const list = []
      for (let i = step - 1; i < cut.sides.length; i += step)list.push(...cut.sides[i])
      strokes(list, '#0a4f4b', 0.75)
      if (px > 0.5)strokes(cut.skin, '#0b5d58', 0.6)
    })
  }
  // Cut open along the middle of its wall: perimeters and gyroid.
  function inside (scale) {
    prepared('inside', scale, () => {
      const v = cut.inside
      area([v.cheek], [], '#11706a')
      area([v.back], v.holes, '#11706a')
      area([v.edge], v.holes, '#06302f')
      strokes(v.fill, '#4ed3c6', 0.85)
      const two = 2.3 * px >= 1.5
      strokes(two ? v.walls : v.walls.slice(0, v.walls.length / 2), '#b4fff5', two ? 0.8 : 1)
    })
  }
  // A band of the diagonal family, between two positions of Design's edge.
  function band (lo, hi) {
    const at = (stop, y) => stop - 29 + (y + 105) * 58 / 146
    g.moveTo(at(lo, -200), -200); g.lineTo(at(hi, -200), -200)
    g.lineTo(at(hi, 60), 60); g.lineTo(at(lo, 60), 60); g.closePath()
  }
  function within (bands, paint) {
    g.save(); g.beginPath()
    for (const [lo, hi] of bands)band(lo, hi)
    g.clip(); paint(); g.restore()
  }
  // The finished print, cut away left of `open`.
  function finished (scale, open) {
    if (open === undefined || open <= LEFT) { printed(scale); return }
    within([[open, 300]], () => printed(scale))
    within([[-300, open]], () => inside(scale))
  }
  function hull (list) {
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    const half = seq => {
      const out = []
      for (const p of seq) {
        while (out.length > 1 && turn(out.at(-2), out.at(-1), p) <= 0)out.pop()
        out.push(p)
      }
      out.pop(); return out
    }
    return [...half(list), ...half(list.slice().reverse())]
  }
  // What has been printed up to layer i, as a shape on the screen.
  const below = cut && cut.layers.map((_, i) => {
    const done = cut.layers.slice(0, i + 1); const flat = l => l.face.flat()
    const foot = done.filter(l => l.z <= 5.6).flatMap(l => [...flat(l), ...flat(l).map(([x, y]) => [x, y + l.z * 1.708])])
    const rest = done.filter(l => l.z >= 5).flatMap(flat)
    return [foot, rest].filter(a => a.length).map(a => hull(a.slice()))
  })
  // The layer being laid down: walls outermost first, infill inside them.
  function laying (layer, walls, fill) {
    area(layer.face, layer.holes, '#08403d')
    let tip
    if (fill > 0) {
      tip = trace(layer.fill, fill)
      g.strokeStyle = '#52d8ca'; g.lineWidth = width(0.8); g.stroke()
    }
    if (walls > 0) {
      const at = trace(layer.walls, walls)
      g.strokeStyle = '#b4fff5'; g.lineWidth = width(0.85); g.stroke()
      if (walls < 1)tip = at
    }
    return tip
  }
  // Where the nozzle is: a small plain point, no glow.
  function nozzle ([x, y]) {
    for (const [r, colour] of [[2, '#06302f'], [1.25, '#ffffff']]) {
      g.beginPath(); g.arc(x, y, r / px, 0, 2 * pi)
      g.fillStyle = colour; g.fill()
    }
  }
  function shell (opacity) {
    stamp(full, 0, 0, 1, opacity * (light ? 0.2 : 0.15))
  }
  // Sliced: from the plate the outline goes round and climbs.
  function spiral (scale, u, fromSolid) {
    const start = ease(0, 0.1, u)
    if (u < 0.1) {
      g.globalAlpha *= 1 - start
      if (fromSolid)stamp(full, 0, 0); else finished(scale, CORNER)
      g.globalAlpha /= 1 - start
      shell(start)
      return
    }
    if (u >= 0.9) {
      const corner = mix(LEFT, CORNER, ease(0.9, 1, u))
      finished(scale, fromSolid ? undefined : corner)
      return
    }
    shell(1)
    if (u < 0.34) {
      // The first layer, path by path.
      const q = (u - 0.1) / 0.24
      const tip = laying(cut.layers[0], clamp(q / 0.5), clamp((q - 0.45) / 0.55))
      if (tip)nozzle(tip)
      return
    }
    const v = (u - 0.34) / 0.56
    const z = v < 0.25 ? mix(1.67, 5.6, v / 0.25) : mix(5.6, 40, (v - 0.25) / 0.75)
    const i = Math.min(cut.layers.length - 1, Math.max(0, Math.round(z / (40 / 24)) - 1))
    g.save(); g.beginPath()
    for (const shape of below[i]) {
      add(shape); g.closePath()
    }
    g.clip(); printed(scale); g.restore()
    const layer = cut.layers[i]
    laying(layer, 1, 1)
    // One continuous outline, round after round, rising with the front.
    const loop = layer.edge; const at = v * 7 % 1
    g.beginPath()
    let last
    for (const line of loop.lines) {
      for (let j = 0; j < line.length; j++) {
        const [x, y, d] = line[j]
        const behind = (at * loop.length - d + loop.length) % loop.length
        if (behind < 0.34 * loop.length) {
          if (last && j && last[2] < d)g.lineTo(x, y); else g.moveTo(x, y)
          last = line[j]
        } else last = null
      }
    }
    g.strokeStyle = '#e4fffb'; g.lineWidth = width(1.15); g.stroke()
    nozzle(trace(loop, at))
  }
  const part = 0.8
  function slice (v, unit) {
    shade(sprites.floor.plate, 0, 96, 1)
    stamp(sprites.plate, 0, 96)
    if (v.alpha <= 0) return
    g.globalAlpha = v.alpha
    shade(sprites.floor.bracket, 0, 92, part)
    g.save()
    g.translate(0, 92); g.scale(part, part)
    const scale = unit * part; const solid = v.from === 'solid'
    if (v.p <= 0) {
      if (solid)stamp(full, 0, 0); else finished(scale, CORNER)
    } else spiral(scale, v.p, solid)
    g.restore()
    g.globalAlpha = 1
  }

  function library (v, unit) {
    const { alpha, spread, fan, open, sides } = v
    if (alpha <= 0 && sides <= 0) return
    const x = (49 + 4 * fan) * spread; const y = 13 * spread + 9 * fan
    const l = 0.51 - 0.038 * spread - 0.03 * fan
    const k = 0.51 - 0.032 * spread - 0.05 * fan
    const middle = alpha * ease(0.26, 0.72, spread)
    const right = x - 2 * spread; const base = 87 - y + 8 * open
    g.globalAlpha = sides
    if (g.globalAlpha > 0) {
      shade(sprites.floor.bracket, right, base, k)
      g.save()
      g.translate(right, base); g.scale(k, k)
      printed(unit * k)
      g.restore()
    }
    const centre = 0.51 + 0.044 * fan
    g.globalAlpha = middle
    if (g.globalAlpha > 0) {
      shade(sprites.floor.bracket, 0, 87, 0.48, 0.68)
      stamp(sprites.mesh, 0, 87 - 8 * fan, centre)
    }
    g.globalAlpha = sides * ease(0.02, 0.325, spread)
    if (g.globalAlpha > 0) {
      shade(sprites.floor.bracket, -x, 87 + y, l)
      const frame = Math.round(fan * (sprites.bracket.length - 1))
      stamp(sprites.bracket[frame], -x, 87 + y, l * (frame ? 1.9 / 1.36 : 1))
    }
    g.globalAlpha = 1
  }

  const scenes = [discover, design, slice, library]
  function paint (ctx, i, c, v, travel, isLight) {
    g = ctx; light = isLight
    ratio = c.ratio || 1
    g.clearRect(0, 0, c.width, c.height)
    g.save()
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.translate(c.cx, c.cy - 66 * c.unit)
    g.scale(c.unit, c.unit)
    scenes[i](v, c.unit)
    g.restore()
    if (!travel) return
    // Two views of ONE moving object in deck coordinates. Canvas bounds
    // and each link's rounded clip leave the actual gap untouched.
    const { scale: k, form, lift } = travel
    const x = travel.x - c.left; const y = travel.y - c.top + 33.5 * k
    if (x + 56 * k < 0 || x - 56 * k > c.width || y + 24 * k < 0 || y - 94 * k > c.height) return
    shade(sprites.floor.bracket, x, y, k, 1 - lift)
    shade(sprites.floor.air, x, y + 28 * k * lift, k * 0.96, 0.56 * lift)
    if (form !== 'sliced')stamp(full, x, y, k)
    else {
      // The same prepared print as on the Slice card, only moved.
      g.save(); g.translate(x, y); g.scale(k, k)
      printed(c.unit * part)
      g.restore()
    }
  }
  // Draw the pictures for these sizes now, not in the first frame.
  function prepare (ctx, cells) {
    g = ctx
    for (const [c, scales] of [[cells[2], [part]], [cells[3], [0.51 - 0.032]]]) {
      ratio = c.ratio || 1
      g.save(); g.globalAlpha = 0
      for (const k of scales) { printed(c.unit * k); if (k === part)inside(c.unit * k) }
      g.restore()
    }
  }
  const forget = () => baked.clear()
  return { duration, pose, cell, transfer, paint, prepare, forget }
}
