// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
import * as G from './glsl'
import { stripSizes } from '../start-strip'
import { boundsOf, camera, type Camera, type Shot } from './camera'
import { bodyOf, fallOf, poseAt, type Track } from './fall'
import { piecesOf } from './pieces'
import { cross, dot, GLASS, hosePath, move, PART, place, spoolAway, spoolTurn, sub, times, unit, at, along, type Mat, type Placed, type Pose, type V3 } from './rig'
import { beltPlaces, beltShape, marksSeen } from './belts'
import { baseSide, connectors, headBits } from './fittings'
import { glassShape, HOSE, hoseIndex, hoseSkin, plugShape, spoolShape, STRAND_ROUND, strandShape, tailShape, unpack } from './shapes'
import { faceKey, paintFace } from './face'
import { paintPlate } from './plate-print'
import type { ScreenState } from '../live-state'
import type { Heights, Look, Part } from './clips/look'

/** One thing that has fallen off the plate: its stretches of lines (from, to, ...), and where it is. */
interface Fallen { of: Path, runs: number[], at: Mat }

/** The soft light from the front, against the main one. */
const FRONT = 0.16

/**
 * Draws the live M1 in its studio: plain WebGL 2, no library, no DOM beyond the canvas it is given, so it runs in a worker.
 * It draws only when asked, and what it draws depends only on the frame it is given.
 *
 * Two ways to the same picture:
 * - `draw`: all of it, every frame (a graphics chip);
 * - `keep` and `drawOver`: what stands still is drawn once, finely and a strip at a time, and kept with its depth; a frame
 *   then only draws the head, the hose and the light over it (a computer without a graphics chip, where the processor
 *   draws every pixel).
 */
export interface Frame {
  /** The stage, CSS pixels, and the canvas's pixels for each. */
  w: number;
  h: number;
  ratio: number;
  shot: Shot;
  pose: Pose;
  day: boolean;
  /** How many of the print's lines are on the plate, and whether the last is being laid now with a hot nozzle, 0 to 1. */
  done: number;
  fresh: number;
  nib: [V3, V3] | null;
  /** It is in no file, as a purge line. */
  nibLoose: boolean;
  nibSize?: [number, number];
  /** How much shows of the head with its rail: less while the camera looks at the screen under it. */
  head: number;
  /** How far each run of the belt has gone since the picture before (belts.ts beltRuns), mm. */
  ran?: V3;
  /** The spool may turn with every frame: on a kept picture it is drawn over it then, not into it. */
  reeling?: boolean;
  /** How far it has turned by printing, radians: that much of look.reel. */
  reeled?: number;
  /** Everything a clip may change (clips/look.ts). */
  look: Look;
  /** The print's colours by the line each holds from; empty: all in `look.ink`. */
  inks?: Array<[number, V3]>;
  /** Without its studio: nothing behind the machine but this grey, 0 to 1 (choice.ts cutChoice). */
  cut?: number;
  /** So many times the main light and the soft one from the front on the machine, if told (choice.ts keyChoice). */
  key?: [number, number];
}

type Values = Record<string, number | ArrayLike<number>>
type Program = (values: Values) => void
interface Mesh { draw: (from?: number, count?: number) => void, fill: (verts: ArrayBufferView, index?: Uint32Array) => void }
interface Path { set: (positions: Float32Array, sizes?: Float32Array) => void, draw: (from: number, to: number) => void, far: (n: number) => number, readonly count: number, bead: V3 }
interface Programs { body: Program, hose: Program, thing: Program, room: Program, path: Program, glass: Program }

/** So many times as long as drawing the turning spool took, it is left as it is: it never takes more than a small share of the time. */
const REEL_REST = 11
/** 0 to 1, softly at both ends. */
const smoothly = (t: number) => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}
const STILL = move(0, 0, 0)
/** Nothing outside of this shows the strips' light (glsl.ts: spill ends 62 mm from the trough): from here to there, mm. */
const STRIPS_LIGHT = { from: [-75, -137, -160] as V3, to: [75, -57, 184] as V3 }
/** The fans, found on the model: under the round opening in the deck beside the screen, and behind the grille in the head's left wall. */
const BASE_FAN = { at: [-51, -109.4, 3] as V3, r: 11.4 }
const HEAD_FAN = { at: [-18.9, -87.2, 28] as V3, r: 10.5 }
/** How strongly the nozzle's light glows through the print's walls: enough to see where it works, no more. */
const THROUGH = 0.13
/** And how much of its heat falls on what is being printed and on the glass over it. */
const ON_PRINT = 0.09
const ON_GLASS = 0.25
/** In the dark all of it shows twice as much. */
const BY_NIGHT = 0.5
const by = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
/** The lights' own colours: the house light and the teal strips. */
const HOUSE: V3 = [1, 1.05, 1.08]
const COOL: V3 = [0.55, 1.15, 1.3]

function invert (a: Mat): Mat {
  const s = [a[0] * a[5] - a[1] * a[4], a[0] * a[6] - a[2] * a[4], a[0] * a[7] - a[3] * a[4], a[1] * a[6] - a[2] * a[5], a[1] * a[7] - a[3] * a[5], a[2] * a[7] - a[3] * a[6]]
  const c = [a[8] * a[13] - a[9] * a[12], a[8] * a[14] - a[10] * a[12], a[8] * a[15] - a[11] * a[12], a[9] * a[14] - a[10] * a[13], a[9] * a[15] - a[11] * a[13], a[10] * a[15] - a[11] * a[14]]
  const d = 1 / (s[0] * c[5] - s[1] * c[4] + s[2] * c[3] + s[3] * c[2] - s[4] * c[1] + s[5] * c[0])
  return new Float32Array([
    a[5] * c[5] - a[6] * c[4] + a[7] * c[3], -a[1] * c[5] + a[2] * c[4] - a[3] * c[3], a[13] * s[5] - a[14] * s[4] + a[15] * s[3], -a[9] * s[5] + a[10] * s[4] - a[11] * s[3],
    -a[4] * c[5] + a[6] * c[2] - a[7] * c[1], a[0] * c[5] - a[2] * c[2] + a[3] * c[1], -a[12] * s[5] + a[14] * s[2] - a[15] * s[1], a[8] * s[5] - a[10] * s[2] + a[11] * s[1],
    a[4] * c[4] - a[5] * c[2] + a[7] * c[0], -a[0] * c[4] + a[1] * c[2] - a[3] * c[0], a[12] * s[4] - a[13] * s[2] + a[15] * s[0], -a[8] * s[4] + a[9] * s[2] - a[11] * s[0],
    -a[4] * c[3] + a[5] * c[1] - a[6] * c[0], a[0] * c[3] - a[1] * c[1] + a[2] * c[0], -a[12] * s[3] + a[13] * s[1] - a[14] * s[0], a[8] * s[3] - a[9] * s[1] + a[10] * s[0]
  ].map(v => v * d))
}

export interface EngineOptions {
  quality: G.Quality;
  model: ArrayBuffer;
  /** The glass as a plain pane, without what shines in it. */
  plainGlass?: boolean;
  pause?: () => Promise<void>;
  /** On the page's own thread: a pause after every single shader, so that a press never waits for more than one. */
  gently?: boolean;
}
export type Engine = Awaited<ReturnType<typeof createEngine>>

export async function createEngine (gl: WebGL2RenderingContext, { quality, model, plainGlass = false, pause = async () => {}, gently = false }: EngineOptions) {
  // ---- programs: asked for all at once, so the browser can build them side by side
  const pending: Array<() => void> = []
  const handles: WebGLProgram[] = []
  const program = (vs: string, fs: string): Program => {
    const p = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    handles.push(p)
    const where: Record<string, WebGLUniformLocation | null> = {}
    pending.push(() => {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const why = gl.getAttachedShaders(p)?.map(s => gl.getShaderInfoLog(s)).join('\n')
        throw new Error(`m1 look: ${gl.getProgramInfoLog(p) || ''} ${why || ''}`)
      }
      gl.useProgram(p)
      for (const [k, u] of Object.entries({ uShadow: 0, uDepth: 1, uScreen: 2, uMark: 3, uPic: 4, uDeep: 5, uLeds: 7, uCells: 8, uBehind: 9 })) {
        const l = gl.getUniformLocation(p, k)
        if (l) gl.uniform1i(l, u)
      }
    })
    return values => {
      gl.useProgram(p)
      for (const [k, x] of Object.entries(values)) {
        if (!(k in where)) where[k] = gl.getUniformLocation(p, k)
        const l = where[k]
        if (!l) continue
        if (typeof x === 'number') gl.uniform1f(l, x)
        else if (x.length % 16 === 0) gl.uniformMatrix4fv(l, false, x as Float32Array)
        else if (x.length === 2) gl.uniform2fv(l, x as Float32Array)
        else if (x.length % 3 === 0) gl.uniform3fv(l, x as Float32Array)
        else gl.uniform4fv(l, x as Float32Array)
      }
    }
  }
  const made = async (vs: string, fs: string): Promise<Program> => {
    const p = program(vs, fs)
    if (gently) await pause()
    return p
  }
  const set = async (q: G.Quality): Promise<Programs> => {
    const light = G.lightCode(q)
    return {
      body: await made(G.bodyV, G.bodyF(light)),
      hose: await made(G.hoseV, G.hoseF(light)),
      thing: await made(G.thingV, G.thingF(light)),
      room: await made(G.roomV, G.roomF(light)),
      path: await made(G.pathV, G.pathF(light)),
      glass: await made(G.glassV, G.glassF(light, q === 'fine'))
    }
  }
  const fine = await set(quality)
  const halo = await made(G.pathV, G.haloF)
  const glow = await made(G.glowV, G.glowF)
  const ring = await made(G.glowV, G.ringF)
  const shine = await made(G.shineV, G.shineF)
  const heights_ = await made(G.glowV, G.heightsF)
  const bodyDepth = await made(G.bodyDepthV, G.noneF)
  const thingDepth = await made(G.thingDepthV, G.noneF)
  const pathDepth = await made(G.pathV, G.noneF)
  const kept = await made(G.keptV, G.keptF)
  const fan = await made(G.glowV, G.fanF)
  /** The plain light, for a camera that moves on a computer without a graphics chip. */
  const quick = quality === 'fine' ? fine : await set('quick')
  await pause()

  // Set once: without a graphics chip every shader is built anew for each way depth is compared.
  gl.depthFunc(gl.LEQUAL)

  // ---- shapes
  type Attribute = [size: number, type: number, offset: number, norm?: boolean, int?: boolean]
  const mesh = (stride: number, attributes: Attribute[], use: number = gl.STATIC_DRAW, mode: number = gl.TRIANGLES): Mesh => {
    const vao = gl.createVertexArray()
    const vb = gl.createBuffer()
    const ib = gl.createBuffer()
    let count = 0
    let indexed = false
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, vb)
    attributes.forEach(([n, type, offset, norm, int], i) => {
      gl.enableVertexAttribArray(i)
      if (int) gl.vertexAttribIPointer(i, n, type, stride, offset)
      else gl.vertexAttribPointer(i, n, type, !!norm, stride, offset)
    })
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib)
    gl.bindVertexArray(null)
    return {
      fill (verts, index) {
        gl.bindVertexArray(vao)
        gl.bindBuffer(gl.ARRAY_BUFFER, vb)
        gl.bufferData(gl.ARRAY_BUFFER, verts, use)
        if (index) {
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)
          indexed = true
          count = index.length
        } else if (!indexed) {
          count = verts.byteLength / stride
        }
      },
      draw (from = 0, n = count - from) {
        if (n <= 0) return
        gl.bindVertexArray(vao)
        if (indexed) gl.drawElements(mode, n, gl.UNSIGNED_INT, from * 4)
        else gl.drawArrays(mode, from, n)
      }
    }
  }
  const F = gl.FLOAT
  const quad = mesh(8, [[2, F, 0]], gl.STATIC_DRAW, gl.TRIANGLE_STRIP)
  quad.fill(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]))
  const shape = unpack(model, p => p === PART.gantry || p === PART.head)
  const m1 = mesh(16, [[3, gl.SHORT, 0], [1, gl.UNSIGNED_BYTE, 6, false, true], [2, gl.BYTE, 8], [4, gl.BYTE, 12]])
  m1.fill(shape.verts, shape.index)
  await pause()
  const glass = mesh(36, [[3, F, 0], [3, F, 12], [3, F, 24]])
  {
    const s = glassShape()
    glass.fill(s.verts, s.index)
  }
  const spool = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const strand = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const tail = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const plug = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const bits = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const bitsAt = { button: 0 }
  const wallMesh = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const wallAt = { wall: 0 }
  const ends = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const both = connectors()
  const belt = mesh(40, [[3, F, 0], [3, F, 12], [4, F, 24]])
  const strap = beltShape()
  let strandLong = 0
  {
    const s = spoolShape()
    spool.fill(s.verts, s.index)
    const t = strandShape()
    strand.fill(t.verts, t.index)
    strandLong = t.index.length
    const e = tailShape()
    tail.fill(e.verts, e.index)
    const p = plugShape()
    plug.fill(p.verts, p.index)
    const h = headBits()
    bits.fill(h.verts, h.index)
    bitsAt.button = h.button
    const w = baseSide()
    wallMesh.fill(w.verts, w.index)
    wallAt.wall = w.wall
    ends.fill(both.verts, both.index)
    belt.fill(strap.verts, strap.index)
  }
  // The hose is bent again whenever the head has moved. So many rings for each turn of its rib, which the shader draws finer.
  const RINGS = HOSE.ribs * (quality === 'fine' ? 5 : 3) + 1
  const hoseVerts = hoseSkin(Array.from({ length: RINGS }, (_, i): V3 => [i, 0, 0]))
  const hoseMesh = mesh(44, [[3, F, 0], [3, F, 12], [2, F, 24], [3, F, 32]], gl.DYNAMIC_DRAW)
  hoseMesh.fill(hoseVerts, hoseIndex(RINGS))
  let bent = ''
  function bend (hx: number, hz: number, off: number) {
    const key = `${hx.toFixed(1)},${hz.toFixed(1)},${off.toFixed(3)}`
    if (key === bent) return
    bent = key
    const p = hosePath(hx, hz, 48, off)
    // Evenly spaced along it, so that its rib is too.
    const long = p.map(() => 0)
    for (let i = 1; i < p.length; i++) long[i] = long[i - 1] + Math.hypot(...sub(p[i], p[i - 1]))
    let i = 1
    const points = Array.from({ length: RINGS }, (_, j) => {
      const to = (j / (RINGS - 1)) * long[p.length - 1]
      while (i < p.length - 1 && long[i] < to) i++
      return along(p[i - 1], sub(p[i], p[i - 1]), (to - long[i - 1]) / Math.max(1e-6, long[i] - long[i - 1]))
    })
    hoseMesh.fill(hoseSkin(points, hoseVerts))
  }

  // ---- what is printed: a line of filament is one instance, two points and how much line there is up to its end
  /** Software draws each instance as a picture of its own, so there every line gets four corners instead. */
  const spread = quality !== 'fine'
  const path = (): Path => {
    const vao = gl.createVertexArray()
    const pb = gl.createBuffer()
    const fb = gl.createBuffer()
    const ib = gl.createBuffer()
    let dimensions: WebGLBuffer | null = null
    let sized = 0
    let indexed = 0
    let count = 0
    let long = new Float32Array(0)
    const self = {
      bead: [0.24, 0.1, 0] as V3,
      get count () { return count },
      far: (n: number) => n > 0 ? long[Math.min(n, count) - 1] ?? 0 : 0,
      set (p: Float32Array, sizes?: Float32Array) {
        count = p.length / 6
        long = new Float32Array(count)
        let sum = 0
        for (let i = 0; i < count; i++) {
          const o = i * 6
          sum += Math.hypot(p[o + 3] - p[o], p[o + 4] - p[o + 1])
          long[i] = sum
        }
        gl.bindVertexArray(null)
        if (spread) {
          const all = new Float32Array(count * 28)
          for (let i = 0; i < count; i++) {
            const o = i * 28
            for (let k = 0; k < 6; k++) all[o + k] = p[i * 6 + k]
            all[o + 6] = long[i]
            all.copyWithin(o + 7, o, o + 7)
            all.copyWithin(o + 14, o, o + 14)
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, pb)
          gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW)
          if (count > indexed) {
            const ix = new Uint32Array(count * 6)
            for (let i = 0; i < count; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6)
            gl.bindVertexArray(vao)
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib)
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW)
            gl.bindVertexArray(null)
            indexed = count
          }
        } else {
          gl.bindBuffer(gl.ARRAY_BUFFER, pb)
          gl.bufferData(gl.ARRAY_BUFFER, p, gl.STATIC_DRAW)
          gl.bindBuffer(gl.ARRAY_BUFFER, fb)
          gl.bufferData(gl.ARRAY_BUFFER, long, gl.STATIC_DRAW)
        }
        sized = sizes ? sizes.length / 2 : 0
        if (sizes) {
          dimensions ??= gl.createBuffer()
          gl.bindBuffer(gl.ARRAY_BUFFER, dimensions)
          // Same pair for each of a software quad’s corners, or one pair per instance.
          const data = spread ? Float32Array.from({ length: sized * 8 }, (_, k) => sizes[(k >> 3) * 2 + k % 2]) : sizes
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
        }
        // Half a layer: the commonest step up in the file.
        const steps = new Map<number, number>()
        let z = 0
        for (let i = 0; i < count; i++) {
          const d = Math.round((p[i * 6 + 5] - z) * 100)
          if (d > 0) steps.set(d, (steps.get(d) ?? 0) + 1)
          z = p[i * 6 + 5]
        }
        const layer = [...steps.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 20
        const h = Math.min(60, Math.max(6, layer)) / 200
        self.bead = [Math.max(0.22, h * 1.1), h, 0]
      },
      draw (from: number, to: number) {
        // A file can start with individually sized purge lines. Its part keeps the normal layer estimate.
        if (from < sized && to > sized) {
          self.draw(from, sized)
          from = sized
        }
        const n = Math.min(to, count) - from
        if (n <= 0) return
        gl.bindVertexArray(vao)
        if (dimensions && from < sized) {
          gl.bindBuffer(gl.ARRAY_BUFFER, dimensions)
          gl.enableVertexAttribArray(3)
          gl.vertexAttribPointer(3, 2, F, false, 8, spread ? 0 : from * 8)
          gl.vertexAttribDivisor(3, spread ? 0 : 1)
        } else if (dimensions) gl.disableVertexAttribArray(3)
        gl.bindBuffer(gl.ARRAY_BUFFER, pb)
        if (spread) {
          for (const i of [0, 1, 2]) {
            gl.enableVertexAttribArray(i)
            gl.vertexAttribPointer(i, i < 2 ? 3 : 1, F, false, 28, i * 12)
          }
          gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_INT, from * 24)
          return
        }
        for (const i of [0, 1]) {
          gl.enableVertexAttribArray(i)
          gl.vertexAttribPointer(i, 3, F, false, 24, from * 24 + i * 12)
          gl.vertexAttribDivisor(i, 1)
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, fb)
        gl.enableVertexAttribArray(2)
        gl.vertexAttribPointer(2, 1, F, false, 4, from * 4)
        gl.vertexAttribDivisor(2, 1)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n)
      }
    }
    return self
  }
  const print = path()
  const loose = path()
  /** The lines themselves, for the body a print makes when it falls. */
  let printLines = new Float32Array(0)
  let looseLines = new Float32Array(0)
  const nib = path()

  // ---- pictures: the wordmark on the glass, the round screen
  const picture = (unitNo: number, source: TexImageSource) => {
    const t = gl.createTexture()
    const put = (s: TexImageSource) => {
      gl.activeTexture(gl.TEXTURE0 + unitNo)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
    put(source)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    return put
  }
  const sheet = (size: number) => {
    const c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : new OffscreenCanvas(size, size)
    return { canvas: c, ctx: c.getContext('2d') as OffscreenCanvasRenderingContext2D }
  }
  {
    const size = quality === 'fine' ? 2048 : 1024
    const { canvas, ctx } = sheet(size)
    paintPlate(ctx, size)
    // What is clear on it has no colour of its own: smaller copies of it would else have dark brims.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    picture(3, canvas)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  }
  const face = sheet(512)
  paintFace(face.ctx, null)
  const faceTo = picture(2, face.canvas)
  let faced = ''
  let said: ScreenState | null = null
  function setScreen (s: ScreenState | null): boolean {
    // The print's own lines, once they are here, and as far as they are laid by the percent it says.
    const print = s && printLines.length ? { lines: printLines, count: printLines.length / 6, done: Math.round(printLines.length / 6 * s.progress / 100), ink: s.colour } : null
    const key = `${faceKey(s)}:${print?.count ?? 0}`
    if (key === faced) return false
    faced = key
    said = s
    paintFace(face.ctx, s, print)
    faceTo(face.canvas)
    return true
  }

  // ---- the strips' pixels, and colours over the glass: small pictures that are written anew when they change
  const cells = (unitNo: number) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unitNo)
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    return (across: number, deep: number, rgba: Uint8Array) => {
      gl.activeTexture(gl.TEXTURE0 + unitNo)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, across, deep, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
    }
  }
  const LEDS = 32
  const ledsTo = cells(7)
  const heightsTo = cells(8)
  ledsTo(1, 1, new Uint8Array(4))
  heightsTo(1, 1, new Uint8Array(4))
  let ledsKey = ''
  function setLeds (look: Look) {
    const key = [look.ledLeft, look.ledRight].map(l => l.map(c => c.map(v => v.toFixed(2)).join()).join(';')).join('|')
    if (key === ledsKey) return
    ledsKey = key
    const rgba = new Uint8Array(LEDS * 2 * 4)
    ;[look.ledLeft, look.ledRight].forEach((strip, row) => {
      for (let i = 0; i < LEDS && strip.length; i++) {
        const c = strip[Math.min(strip.length - 1, Math.floor((i / LEDS) * strip.length))]
        // As a root, so that the dim ones keep their steps.
        for (let k = 0; k < 3; k++) rgba[(row * LEDS + i) * 4 + k] = Math.round(Math.sqrt(Math.min(1, Math.max(0, c[k]))) * 255)
      }
    })
    ledsTo(LEDS, 2, rgba)
  }
  let heightsNow: Heights | null = null
  let heightsKey = ''
  function setHeights (h: Heights | null) {
    heightsNow = h
    if (!h) return
    const key = `${h.across},${h.deep},${h.cells.join()}`
    if (key === heightsKey) return
    heightsKey = key
    heightsTo(h.across, h.deep, h.cells)
  }

  // ---- the shadow of the light above
  const SIZE = quality === 'fine' ? 1536 : 1024
  const texture = (unitNo: number, format: number, w: number, h: number) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unitNo)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    return t
  }
  const shadow = texture(0, gl.DEPTH_COMPONENT24, SIZE, SIZE)
  const shadowTo = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadow, 0)
  gl.drawBuffers([gl.NONE])
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  for (const [u, compare] of [[0, true], [1, false]] as const) {
    const s = gl.createSampler()!
    const f = compare ? gl.LINEAR : gl.NEAREST
    gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, f)
    gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, f)
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (compare) {
      gl.samplerParameteri(s, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
      gl.samplerParameteri(s, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
    }
    gl.bindSampler(u, s)
  }
  const bindShadow = (t: WebGLTexture | null) => {
    for (const u of [gl.TEXTURE0, gl.TEXTURE1]) {
      gl.activeTexture(u)
      gl.bindTexture(gl.TEXTURE_2D, t)
    }
  }
  // Where the browser builds shaders side by side, wait for them without holding anything up.
  const side = gl.getExtension('KHR_parallel_shader_compile')
  if (side) {
    for (let i = 0; i < 400 && handles.some(p => !gl.getProgramParameter(p, side.COMPLETION_STATUS_KHR)); i++) await new Promise(resolve => setTimeout(resolve, 16))
  }
  for (const ready of pending) {
    ready()
    await pause()
  }

  // ---- one picture
  interface Scene {
    f: Frame;
    cam: Camera;
    P: Placed;
    /** The glass's underside, and where the print is that hangs from it. */
    under: Mat;
    /** The things a print has fallen into, where they are; null while it hangs. */
    fallen: Fallen[] | null;
    spoolAt: Mat;
    lights: Values;
    /** Where the soft light from the front stands. */
    fill: V3;
    noz: V3;
    sun: Mat;
    key: V3;
    headBox: number[];
    heat: number;
  }
  /** The model's parts in the order it numbers them (rig.ts PART), by the names clips use. */
  const LIT: Part[] = ['base', 'spine', 'bed', 'rail', 'head', 'knob', 'belt', 'connector', 'socket', 'lever', 'bed']
  const glowOf = (look: Look, part: Part): V3 => {
    const l = look.lights[part]
    return l ? by(l.colour, l.amount) : [0, 0, 0]
  }
  /** What falls when the print lets go of the plate, each thing by itself; worked out then. `of`: the lines it is made of. */
  let falls: Array<{ of: Path, runs: number[], track: Track }> | null = null
  /** Where each of them is on its way down; null while the print hangs under the glass. */
  function falling (f: Frame): Fallen[] | null {
    const ms = f.look.partFallen
    if (ms === undefined) {
      falls = null
      return null
    }
    falls ??= [{ of: print, lines: printLines, count: Math.min(f.done, print.count) }, { of: loose, lines: looseLines, count: loose.count }]
      .flatMap(({ of, lines, count }) => piecesOf(lines, count).runs.map(runs => ({ of, runs, body: bodyOf([{ lines, count, runs }]) })))
      .flatMap(({ of, runs, body }) => body ? [{ of, runs, track: fallOf(body) }] : [])
    return falls.map(({ of, runs, track }) => ({ of, runs, at: poseAt(track, ms) }))
  }
  /** Lines `from` to `to` of a print: as they hang, or each fallen thing's own where that is. `put`: tells the program where. */
  function drawLines (s: Scene, of: Path, from: number, to: number, put: (at: Values) => void) {
    if (!s.fallen) return of.draw(from, to)
    for (const fallen of s.fallen) {
      if (fallen.of !== of) continue
      put({ uAt: fallen.at })
      for (let k = 0; k < fallen.runs.length; k += 2) {
        const [a, b] = [Math.max(from, fallen.runs[k]), Math.min(to, fallen.runs[k + 1])]
        if (b > a) of.draw(a, b)
      }
    }
  }
  function scene (f: Frame): Scene {
    const cam = camera(f.shot, f.w, f.h)
    const P = place(f.pose)
    const down = move(0, -GLASS.t, 0)
    const under = times(P.glass, down)
    // The studio turns with the camera, but never goes under the table or over the top with it.
    const a = f.shot.yaw
    const R = (x: number, y: number, z: number): V3 => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)]
    const key = f.day ? R(-260, 620, 60) : R(-190, 560, -210)
    const noz: V3 = [P.head[0] + 0.62, -69.6, P.head[1] - 2.08]
    const heat = f.look.nozzle
    setLeds(f.look)
    setHeights(f.look.heights)
    const top = by(HOUSE, f.day ? 1.45 : 0.60)
    const rim = by(COOL, f.day ? 1.25 : 0.92)
    // What lies on the table beside the machine throws its shadow too: the light reaches as far then.
    const wide = Math.max(smoothly(f.pose.off / 0.6), smoothly(f.pose.unplugged / 0.6))
    const k = 1 / (268 + 86 * wide)
    const s = unit(key)
    const r = unit(cross([0, 1, 0], s))
    const u = cross(s, r)
    const c: V3 = [34 * smoothly(f.pose.off / 0.6) - 24 * smoothly(f.pose.unplugged / 0.6), -40, 36]
    const sun = new Float32Array([
      r[0] * k, u[0] * k, -s[0] / 420, 0, r[1] * k, u[1] * k, -s[1] / 420, 0, r[2] * k, u[2] * k, -s[2] / 420, 0,
      -dot(r, c) * k, -dot(u, c) * k, dot(s, c) / 420, 1
    ])
    const fill = R(-760, 180, 620)
    const lights: Values = {
      uEye: cam.eye,
      uKey: key,
      // For a picture with more of it, it stands low before the machine: only from there does it shine back off the base's front.
      uFill: f.key ? R(-260, -300, 900) : fill,
      uRimA: R(500, 60, -380),
      uRimB: R(-540, 40, -300),
      uTop: by(top, f.key?.[0] ?? 1),
      uFront: FRONT * (f.key ? f.key[1] / f.key[0] : 1),
      uRim: rim,
      uEnvHi: f.day ? [1.02, 1.08, 1.10] : add(by(top, 0.034), by(rim, 0.014)),
      uEnvLo: f.day ? [0.09, 0.14, 0.15] : add(by(rim, 0.010), by(top, 0.004)),
      uAmb: f.day ? [0.52, 0.56, 0.57] : by(top, 0.03),
      uHeat: [2 * heat, 0.84 * heat, 0.18 * heat],
      uNoz: noz,
      uDay: f.day ? 1 : 0,
      uSun: sun,
      uStep: shape.steps,
      uView: cam.view,
      uApart: 0,
      uPale: f.look.pale,
      uInk: f.look.ink,
      uInkWas: f.look.inkBefore,
      uInkAt: f.look.inkAt,
      uFilled: f.look.hoseFilled,
      uPlain: plainGlass ? 1 : 0,
      uGlow: LIT.flatMap(p => glowOf(f.look, p)),
      uGlowScreen: glowOf(f.look, 'screen')
    }
    return {
      f,
      cam,
      P,
      under,
      fallen: falling(f),
      sun,
      lights,
      fill,
      noz,
      key,
      heat,
      spoolAt: times(P.arm, times(spoolAway(f.look.spoolOff), spoolTurn(f.look.reel))),
      headBox: [P.head[0] + 17, P.head[1] + 36, 0, f.head]
    }
  }

  /** Lines shown of a big print: the mirror and the shadow need fewer. */
  const pathValues = (s: Scene, of: Path, look: V3, px: number): Values => ({ uAt: s.under, uSeen: s.f.look.partSeen, uLook: look, uBead: of.bead, uFat: px, uFlip: 0 })

  const RUN = { all: [0, shape.index.length], still: [0, shape.still], moves: [shape.still, shape.index.length - shape.still] } as const
  /** `head`: with what the head and the hose throw, which is left out of a picture that is kept while they move. */
  function shadows (s: Scene, head: boolean, lines: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTo)
    gl.viewport(0, 0, SIZE, SIZE)
    gl.disable(gl.BLEND)
    gl.disable(gl.SCISSOR_TEST)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    // While the shadow is being drawn, its own texture must not be read.
    bindShadow(null)
    bodyDepth({ uSun: s.sun, uStep: shape.steps, uPart: s.P.parts })
    m1.draw(...RUN[head && s.f.head > 0.5 ? 'all' : 'still'])
    thingDepth({ uSun: s.sun, uAt: STILL })
    wallMesh.draw()
    if (head) {
      thingDepth({ uSun: s.sun, uAt: STILL })
      hoseMesh.draw()
      for (const [run, m] of endsAt(s)) {
        thingDepth({ uAt: m })
        ends.draw(...run)
      }
      for (const [run, m] of beltsAt(s)) {
        thingDepth({ uAt: m })
        belt.draw(...run)
      }
    }
    if (s.f.look.spool && s.f.look.spoolOff < 0.5) {
      thingDepth({ uSun: s.sun, uAt: s.spoolAt })
      spool.draw()
    }
    if (lines > 0 && s.f.look.partSeen > 0.5) {
      pathDepth({ ...pathValues(s, print, by(unit(s.key), 4000), 0.35), uView: s.sun })
      drawLines(s, print, 0, lines, pathDepth)
    }
    bindShadow(shadow)
  }

  /** The hose's two connectors, each with where it is. Only the first is one that the printer knows of. */
  const endsAt = (s: Scene): Array<[[number, number], Mat]> => [[both.head, s.P.parts.slice(PART.plugA * 16, PART.plugA * 16 + 16)], [both.root, s.P.parts.slice(PART.plugB * 16, PART.plugB * 16 + 16)]]

  /** The belt's three runs, each with where it is. */
  const beltsAt = (s: Scene): Array<[[number, number], Mat]> => {
    const at = beltPlaces(s.P.head[1])
    return (['rail', 'channel', 'back'] as const).map(run => [strap.runs[run], at[run]])
  }

  /** The fans turn by themselves, so they are drawn with what moves, never into the kept picture. */
  function fans (s: Scene) {
    const { headFan } = s.f.look
    const v = { uView: s.cam.view, uPale: s.f.look.pale, uDay: s.f.day ? 1 : 0, uTint3: s.f.day ? [0.42, 0.45, 0.46] : [0.075, 0.105, 0.115] }
    fan({ ...v, uAt: BASE_FAN.at, uRight: [1, 0, 0], uUpward: [0, 0, 1], uSize: [BASE_FAN.r, BASE_FAN.r], uTurn: 0, uFoam: 1 })
    quad.draw()
    if (s.f.head < 1) return
    fan({ ...v, uAt: [HEAD_FAN.at[0] + s.P.head[0], HEAD_FAN.at[1], HEAD_FAN.at[2] + s.P.head[1]], uRight: [0, 0, 1], uUpward: [0, 1, 0], uSize: [HEAD_FAN.r, HEAD_FAN.r], uTurn: headFan, uFoam: 0 })
    quad.draw()
  }
  /** The solid things. `run`: all of them, only what stands still, or only what moves with the head. */
  function solids (s: Scene, g: Programs, run: keyof typeof RUN, flip: number) {
    const v = { ...s.lights, uFlip: flip }
    const head = run !== 'still'
    const rest = run !== 'moves'
    if (rest || s.f.head > 0) {
      g.body({ ...v, uPart: s.P.parts, uAcross: s.P.head[0], uHeadSeen: s.f.head, uPlateSeen: s.f.look.plateSeen, uHeadBox: s.headBox })
      m1.draw(...RUN[run])
    }
    if (head) {
      g.hose({ ...v, uGlowOne: glowOf(s.f.look, 'hose') })
      hoseMesh.draw()
      if (s.f.head > 0) {
        g.thing({ ...v, uSeen: s.f.head, uAt: move(s.P.head[0], 0, s.P.head[1]), uGlowOne: glowOf(s.f.look, 'head') })
        bits.draw(0, bitsAt.button)
        g.thing({ uGlowOne: glowOf(s.f.look, 'button') })
        bits.draw(bitsAt.button)
        g.thing({ uRun: s.P.head, uMarks: marksSeen(s.f.ran ?? [0, 0, 0]), uGlowOne: glowOf(s.f.look, 'belt') })
        for (const [run, m] of beltsAt(s)) {
          g.thing({ uAt: m })
          belt.draw(...run)
        }
      }
      const [[run, m]] = endsAt(s)
      g.thing({ ...v, uSeen: s.f.head, uAt: m, uLamp: s.f.look.plugged, uGlowOne: glowOf(s.f.look, 'connector') })
      ends.draw(...run)
    }
    if (rest) {
      // The base's end stands still, or the whole picture is drawn anew anyway while it is on its way (serve.ts keyOf).
      const [, [run, m]] = endsAt(s)
      g.thing({ ...v, uSeen: 1, uAt: m, uLamp: 0, uGlowOne: [0, 0, 0] })
      ends.draw(...run)
      g.thing({ uAt: STILL })
      wallMesh.draw(wallAt.wall)
      g.thing({ uGlowOne: glowOf(s.f.look, 'base') })
      wallMesh.draw(0, wallAt.wall)
    }
    // The spool hangs too high to be seen in the table.
    if (rest && !flip) {
      g.thing({ ...v, uSeen: 1, uAt: STILL, uGlowOne: glowOf(s.f.look, 'socket') })
      plug.draw()
    }
    if (head && !flip) fans(s)
    // One that turns is laid over the kept picture instead (reelOver).
    if (!flip && (run === 'all' || (run === 'still' && !s.f.reeling))) spools(s, g)
  }
  /** The spool with the filament on and off it. */
  function spools (s: Scene, g: Programs) {
    if (!s.f.look.spool || s.f.look.spoolOff >= 1) return
    const v = { ...s.lights, uFlip: 0 }
    const seen = Math.min(1, (1 - s.f.look.spoolOff) / 0.3)
    g.thing({ ...v, uSeen: seen, uSpool: [s.spoolAt[12], s.spoolAt[13]], uAt: s.spoolAt, uGlowOne: glowOf(s.f.look, 'spool') })
    spool.draw()
    if (s.f.look.tail > 0) tail.draw()
    if (s.f.look.strand > 0) {
      g.thing({ uAt: s.P.arm, uDoubt: s.f.look.strandDoubt ? 1 : 0 })
      strand.draw(0, Math.round(strandLong * Math.min(1, s.f.look.strand) / (STRAND_ROUND * 6)) * STRAND_ROUND * 6)
      g.thing({ uDoubt: 0 })
    }
  }
  /** Half a pixel in millimetres at the glass: a line is never drawn thinner. */
  const fat = (s: Scene, ratio: number) => 0.5 / (s.f.shot.scale * ratio)
  /** `near`: once more over the glass, so that only what is this near to it is seen, mm. */
  function lines (s: Scene, g: Programs, from: number, to: number, ratio: number, live: boolean, near = 0) {
    if (s.f.look.partSeen <= 0.01) return
    const now = print.far(s.f.done)
    const last = nib.count && s.f.nib ? s.f.nib[1][2] : 0
    const dark = s.f.day ? 1 : BY_NIGHT
    const value = (of: Path, high: number): Values => ({
      ...s.lights, ...pathValues(s, of, s.cam.eye, fat(s, ratio)), uNow: now, uHigh: high, uNear: near, uFresh: s.f.fresh * dark, uLit: s.heat * THROUGH * dark, uHeat: by(s.lights.uHeat as V3, ON_PRINT * dark)
    })
    if (to > from) {
      g.path(value(print, 0))
      const high = topOf(to)
      g.path({ uHigh: high })
      const inks = s.f.inks
      if (!inks?.length) drawLines(s, print, from, to, g.path)
      // What was laid before a change keeps its colour: a stretch of the same lines for each.
      else {
        inks.forEach(([start, ink], i) => {
          const [a, b] = [Math.max(from, i ? start : 0), Math.min(to, inks[i + 1]?.[0] ?? to)]
          if (b <= a) return
          g.path({ uInk: ink })
          drawLines(s, print, a, b, g.path)
        })
      }
    }
    if (loose.count) {
      g.path({ ...value(loose, 0), uNow: loose.far(loose.count), uFresh: s.f.nib && !live ? 0 : s.f.fresh * dark })
      drawLines(s, loose, 0, loose.count, g.path)
    }
    if (live && s.f.nib) {
      const size = s.f.nibSize
      nib.bead = size?.[1] ? [size[0] / 2, size[1] / 2, 0] : print.count && !s.f.nibLoose ? print.bead : loose.bead
      g.path({ ...value(nib, last), uNow: nib.far(1), uFresh: s.f.fresh * dark })
      nib.draw(0, 1)
    }
  }
  /** The nozzle's height at a line, for how near the heat is. */
  let heights = new Float32Array(0)
  const topOf = (n: number) => n > 0 ? heights[Math.min(n, heights.length) - 1] ?? 0 : 0
  /** How many of the first `n` lines there are up to this height. A print is laid from below up. */
  function linesTo (n: number, height: number): number {
    let [lo, hi] = [0, Math.min(n, heights.length)]
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (heights[m] <= height) lo = m + 1
      else hi = m
    }
    return lo
  }

  function room (s: Scene, g: Programs) {
    if (s.f.cut !== undefined) return
    const day = s.f.day
    gl.disable(gl.DEPTH_TEST)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.SRC_ALPHA)
    // Its alpha says how much it mirrors. It doesn't stay in the picture: there it means the strips' light (glsl.ts keptF), and
    // where the machine's outline meets the table, one pixel holds a little of both.
    gl.colorMask(true, true, true, false)
    g.room({
      ...s.lights,
      uBack: invert(s.cam.view),
      uTop: by(s.lights.uTop as V3, 1 / (s.f.key?.[0] ?? 1)),
      uFront: FRONT,
      uFill: s.fill,
      uHeadBox: s.headBox,
      uWide: Math.max(0.75, (s.f.w / s.f.h) * 0.8),
      // By day the colours of the paper as they show; by night the dark's own light, before the film.
      uWall: day ? [0.835, 0.885, 0.885] : [0.0030, 0.0043, 0.0047],
      uHalo: day ? [0.972, 0.985, 0.984] : [0.0022, 0.0062, 0.0068]
    })
    quad.draw()
    gl.colorMask(true, true, true, true)
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
  }
  /** The picture so far, with smaller and smaller copies of it: what satin glass softens. */
  let behind: { pic: WebGLTexture, w: number, h: number } | null = null
  function takeBehind (w: number, h: number) {
    gl.activeTexture(gl.TEXTURE9)
    if (behind?.w !== w || behind.h !== h) {
      if (behind) gl.deleteTexture(behind.pic)
      behind = { pic: gl.createTexture()!, w, h }
      gl.bindTexture(gl.TEXTURE_2D, behind.pic)
      // As the canvas is: without alpha.
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGB8, w, h)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    } else gl.bindTexture(gl.TEXTURE_2D, behind.pic)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h)
    gl.generateMipmap(gl.TEXTURE_2D)
  }
  /**
   * What of the print is so near the glass (mm) that it is seen clear through it; and how fast that is lost. Drawn once more
   * with every frame: without a graphics chip only what touches it.
   */
  const [NEAR, LOST] = quality === 'fine' ? [9, 2.6] : [1, 0.4]
  /** What is seen through or shines: the glass, the light round the nozzle, the line still hot, the marks. */
  /** The strips' light in the satin glass. */
  function shines (s: Scene) {
    const seen = s.f.look.plateSeen
    if (seen <= 0 || !(s.f.look.ledLeft.length + s.f.look.ledRight.length)) return
    const m = s.P.glass
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    shine({ uView: s.cam.view, uPale: s.f.look.pale, uDay: s.f.day ? 1 : 0, uAt: at(m, [0, 0.15, 0]), uRight: [m[0], m[1], m[2]], uUpward: [m[8], m[9], m[10]], uSize: [100, 90], uHeadBox: s.headBox, uSeen: seen })
    quad.draw()
    gl.depthMask(true)
    gl.disable(gl.BLEND)
  }
  /** `apart`: without the strips' light, which is laid on by itself then. */
  function clear (s: Scene, g: Programs, ratio: number, apart = false) {
    const f = s.f
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    const seen = f.look.plateSeen
    const across: V3 = [s.under[0], s.under[1], s.under[2]]
    const deep: V3 = [s.under[8], s.under[9], s.under[10]]
    // Printer millimetres to the glass's underside.
    const on = (x: number, y: number, down: number) => at(s.under, [x - GLASS.x, -down, y - GLASS.z])
    const hot = () => {
      if (f.fresh > 0.01 && f.look.partSeen > 0.01) {
        const of = f.nib && (f.nibLoose || !print.count) ? loose : print
        const to = of === print ? f.done : loose.count
        if (to > 0) {
          halo({ ...s.lights, ...pathValues(s, of, s.cam.eye, 3.4), uNow: of.far(to), uFresh: f.fresh * (f.day ? 1 : BY_NIGHT) })
          of.draw(Math.max(0, to - 260), to)
        }
      }
    }
    if (seen <= 0) hot()
    else {
      g.glass({ ...s.lights, uHeat: by(s.lights.uHeat as V3, ON_GLASS * (f.day ? 1 : BY_NIGHT)), uFlip: 0, uAt: s.P.glass, uHeadBox: s.headBox, uPx: f.shot.scale * ratio, uK: seen, uWarm: f.look.edge, uGlowOne: glowOf(f.look, 'glass') })
      glass.draw()
      if (!apart) {
        shines(s)
        gl.enable(gl.BLEND)
        gl.depthMask(false)
      }
      // Looked at from above, what is printed on its underside is seen through it: the first layers clear, the rest as satin glass shows it.
      if (dot(sub(s.cam.eye, at(s.P.glass, [0, 0, 0])), [s.P.glass[4], s.P.glass[5], s.P.glass[6]]) > 0) lines(s, g, 0, linesTo(Math.min(f.done, print.count), NEAR), ratio, true, LOST)
      hot()
      const h = heightsNow
      if (h && h.amount > 0) {
        heights_({ uView: s.cam.view, uPale: f.look.pale, uRight: across, uUpward: deep, uAt: on((h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2, 0.1), uSize: [(h.x1 - h.x0) / 2, (h.y1 - h.y0) / 2], uTint: [1, 1, 1, h.amount * seen] })
        quad.draw()
      }
      for (const r of f.look.rings) {
        if (r.amount <= 0) continue
        ring({ uView: s.cam.view, uRight: across, uUpward: deep, uAt: on(r.x, r.y, 0.2), uSize: [r.size, r.size], uTint: [...by(r.colour, r.amount), r.amount], uSharp: r.fill })
        quad.draw()
      }
    }
    if (f.look.tip && f.head > 0.5) {
      const { colour, amount, spread } = f.look.tip
      const e = amount * (1 - f.look.pale)
      const p = along(s.noz, s.cam.back, 6)
      const facing = { uView: s.cam.view, uRight: s.cam.right, uUpward: s.cam.up, uAt: p }
      // In front of the glass it touches from below; by day a light has to cover to be seen.
      for (const [size, tint, sharp] of [[24, 0.42, 5], [6.5, 1, 2.2]]) {
        glow({ ...facing, uSize: [size, size], uTint: [...by(colour, e * tint), (f.day ? 0.9 : 0.15) * e * tint], uSharp: sharp })
        quad.draw()
      }
      if (spread > 0 && spread < 1) {
        const out = 7 + 22 * spread
        ring({ ...facing, uSize: [out, out], uTint: [...by(colour, e), e], uSharp: 0 })
        quad.draw()
      }
    }
    if (s.heat > 0.01 && f.head > 0.5) {
      const e = Math.min(1.3, s.heat) * (1 - f.look.pale)
      const over = f.day ? 0.85 : 0
      const spot = (p: V3, size: number, tint: V3, sharp: number, cover: number) => {
        glow({ uView: s.cam.view, uRight: s.cam.right, uUpward: s.cam.up, uAt: p, uSize: [size, size], uTint: [...by(tint, e), cover * e], uSharp: sharp })
        quad.draw()
      }
      gl.disable(gl.DEPTH_TEST)
      spot(s.noz, 46, f.day ? [0.09, 0.038, 0.008] : [0.034, 0.014, 0.003], 6.5, over * 0.10)
      gl.enable(gl.DEPTH_TEST)
      const near = along(s.noz, s.cam.back, 4)
      spot(near, 9, [0.42, 0.20, 0.055], 6, over * 0.4)
      spot(near, 3.4, [1, 0.86, 0.6], 4, over)
    }
    gl.depthMask(true)
    gl.disable(gl.BLEND)
  }

  /** The dark table is polished; by day the machine stands on paper. */
  const mirrored = (s: Scene) => !s.f.day && s.f.cut === undefined && s.cam.eye[1] > -157

  // ---- all of it, every frame
  function draw (f: Frame, to: WebGLFramebuffer | null, w: number, h: number, ratio: number, g: Programs = fine) {
    const s = scene(f)
    const rough = g === quick && quick !== fine
    // A camera that moves on a slow computer sees every n-th line of a big print.
    const n = Math.min(f.done, print.count)
    bend(s.P.head[0], s.P.head[1], f.look.hoseOff)
    if (!rough) shadows(s, true, n)
    gl.bindFramebuffer(gl.FRAMEBUFFER, to)
    gl.viewport(0, 0, w, h)
    backdrop(f)
    if (!rough && mirrored(s)) {
      solids(s, g, 'all', 1)
      gl.clear(gl.DEPTH_BUFFER_BIT)
    }
    room(s, g)
    solids(s, g, 'all', 0)
    lines(s, g, 0, n, ratio, true)
    if (g === fine && quality === 'fine' && s.f.look.plateSeen > 0 && !plainGlass) takeBehind(w, h)
    clear(s, g, ratio)
  }
  function backdrop (f: Frame) {
    const c = f.cut !== undefined ? [f.cut, f.cut, f.cut] : f.day ? [0.9, 0.93, 0.93] : [0, 0, 0]
    gl.clearColor(c[0], c[1], c[2], 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.depthMask(true)
  }

  // ---- the kept picture
  interface Target { to: WebGLFramebuffer, pic: WebGLTexture, deep: WebGLTexture, w: number, h: number }
  const target = (w: number, h: number): Target => {
    const pic = texture(6, gl.RGBA8, w, h)!
    const deep = texture(6, gl.DEPTH_COMPONENT24, w, h)!
    gl.bindTexture(gl.TEXTURE_2D, null)
    const to = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, to)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pic, 0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, deep, 0)
    return { to, pic, deep, w, h }
  }
  const drop = (t: Target | null) => {
    if (!t) return
    gl.deleteFramebuffer(t.to)
    gl.deleteTexture(t.pic)
    gl.deleteTexture(t.deep)
  }
  const sized = (t: Target | null, w: number, h: number): Target => {
    if (t && t.w === w && t.h === h) return t
    drop(t)
    return target(w, h)
  }
  let front: Target | null = null
  let back: Target | null = null
  let strip: Target | null = null
  let small: Target | null = null
  let flat: Target | null = null
  let calm: Target | null = null
  let over_: { to: WebGLFramebuffer, pic: WebGLRenderbuffer, deep: WebGLRenderbuffer, w: number, h: number } | null = null

  /**
   * Draws what stands still, strips of `rows` rows from the top, each at four points a pixel. Every `next` is one strip;
   * true once the picture is whole and in front.
   */
  function * keep (f: Frame, head: boolean): Generator<number, void, number> {
    const s = scene(f)
    if (!head) s.headBox[3] = 0
    // The nozzle's light comes and goes with every frame over it, and so does the strips', which breathes all the time.
    s.heat = 0
    s.lights.uHeat = [0, 0, 0]
    s.lights.uApart = 1
    const n = Math.min(f.done, print.count)
    const [w, h] = [Math.round(f.w * f.ratio), Math.round(f.h * f.ratio)]
    bend(s.P.head[0], s.P.head[1], f.look.hoseOff)
    shadows(s, head, n)
    yield 0
    back = sized(back, w, h)
    let y = 0
    let rows = 32
    while (y < h) {
      rows = Math.min(rows, h - y)
      strip = sized(strip, w * 2, 256)
      gl.bindFramebuffer(gl.FRAMEBUFFER, strip.to)
      gl.viewport(0, -y * 2, w * 2, h * 2)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(0, 0, w * 2, rows * 2)
      backdrop(f)
      if (mirrored(s)) {
        solids(s, fine, 'still', 1)
        gl.clear(gl.DEPTH_BUFFER_BIT)
      }
      room(s, fine)
      solids(s, fine, 'still', 0)
      lines(s, fine, 0, n, f.ratio * 2, false)
      gl.disable(gl.SCISSOR_TEST)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, strip.to)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, back.to)
      gl.blitFramebuffer(0, 0, w * 2, rows * 2, 0, y, w, y + rows, gl.COLOR_BUFFER_BIT, gl.LINEAR)
      gl.blitFramebuffer(0, 0, w * 2, rows * 2, 0, y, w, y + rows, gl.DEPTH_BUFFER_BIT, gl.NEAREST)
      y += rows
      const want = yield y / h
      rows = Math.max(4, Math.min(128, Math.round(want || rows)))
    }
    const t = front
    front = back
    back = t
    spunOn = null
  }

  /** Where a frame over the kept picture is drawn: four points a pixel, for the edges of what moves. */
  function sizeOver (w: number, h: number) {
    if (over_?.w === w && over_.h === h) return over_
    if (over_) {
      gl.deleteFramebuffer(over_.to)
      gl.deleteRenderbuffer(over_.pic)
      gl.deleteRenderbuffer(over_.deep)
    }
    const buffer = (format: number) => {
      const b = gl.createRenderbuffer()!
      gl.bindRenderbuffer(gl.RENDERBUFFER, b)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, format, w, h)
      return b
    }
    over_ = { to: gl.createFramebuffer()!, pic: buffer(gl.RGBA8), deep: buffer(gl.DEPTH_COMPONENT24), w, h }
    gl.bindFramebuffer(gl.FRAMEBUFFER, over_.to)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, over_.pic)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, over_.deep)
    return over_
  }
  /** The kept picture with its depth, under what comes next. `strips`: with their light. */
  function putBack (t: Target, s: Scene, strips = true) {
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.depthFunc(gl.ALWAYS)
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D, t.pic)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, t.deep)
    kept({ uBack: invert(s.cam.view), uNoz: s.noz, uInk: s.f.look.ink, uPale: s.f.look.pale, uDay: s.f.day ? 1 : 0, uStrips: strips ? 1 : 0, uLit: s.heat * s.f.head * THROUGH * (s.f.day ? 1 : BY_NIGHT) })
    quad.draw()
    gl.depthFunc(gl.LEQUAL)
  }

  /** The kept picture with the spool over it as it is turned now, kept in its turn: until when, and on which picture. */
  let spun: Target | null = null
  let spunOn: Target | null = null
  let spunUntil = 0
  let reelMs = 0
  /**
   * While it prints the spool turns, a few degrees a second. Drawn with every frame it would cost as much as everything else
   * that moves; so it is drawn a few times a second, more rarely the longer it takes here, and kept in between.
   */
  function reelOver (t: Target, s: Scene): Target {
    const from = performance.now()
    if (spun && spunOn === t && from < spunUntil) return spun
    const over = sizeOver(t.w, t.h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, over.to)
    gl.viewport(0, 0, t.w, t.h)
    putBack(t, { ...s, heat: 0 }, false)
    spools(s, quick)
    spun = sized(spun, t.w, t.h)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, over.to)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, spun.to)
    gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    settle()
    const now = performance.now()
    reelMs = now - from
    spunOn = t
    spunUntil = now + Math.max(180, reelMs * REEL_REST)
    return spun
  }

  /**
   * A frame over the kept picture: the head, the hose, the lines laid since, and all that shines. `since`: the lines in the
   * kept picture; `shade`: that picture has no shadow of the head, so a soft one goes under it. `apart`: without the strips'
   * light, which alpha tells then. It ends in `to`, one point a pixel, with its depth if the strips' light is to be laid on.
   */
  function over (front: Target, s: Scene, since: number, shade: boolean, apart: boolean, to: Target) {
    const { f } = s
    const { w, h } = front
    s.lights.uApart = apart ? 1 : 0
    bend(s.P.head[0], s.P.head[1], f.look.hoseOff)
    const base = f.reeling ? reelOver(front, s) : front
    const over = sizeOver(w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, over.to)
    gl.viewport(0, 0, w, h)
    putBack(base, s, !apart)
    if (shade && f.head > 0.5) {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(false)
      glow({ uView: s.cam.view, uRight: [1, 0, 0], uUpward: [0, 0, 1], uAt: [s.headBox[0], -106.4, s.headBox[1]], uSize: [66, 84], uTint: [0, 0, 0, f.day ? 0.5 : 0.75], uSharp: 2.4 })
      quad.draw()
      gl.depthMask(true)
      gl.disable(gl.BLEND)
    }
    solids(s, quick, 'moves', 0)
    lines(s, quick, Math.min(since, f.done), Math.min(f.done, print.count), f.ratio, true)
    clear(s, quick, f.ratio, apart)
    // First its four points a pixel into one, then onto the canvas: a canvas without alpha takes only the second kind of copy.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, over.to)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.to)
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, apart ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.COLOR_BUFFER_BIT, gl.NEAREST)
  }

  /** A picture as it is, onto another, with its depth, or with none onto the canvas. */
  function copy ({ to, w, h }: Target, onto: Target | null) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, onto && onto.to)
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, onto ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /** A frame over the kept picture. */
  function drawOver (f: Frame, since: number, shade: boolean) {
    if (!front) return
    flat = sized(flat, front.w, front.h)
    over(front, scene(f), since, shade, false, flat)
    copy(flat, null)
  }

  /**
   * The same where nothing moves, and only the strips' light changes: on a real printer that breathes all the time. The
   * picture without it is put aside once; `again`: that one still holds. Then the light is laid on where it falls, no more.
   */
  function drawStrips (f: Frame, since: number, shade: boolean, again: boolean) {
    if (!front) return
    const s = scene(f)
    const { w, h } = front
    if (!again || calm?.w !== w || calm.h !== h) {
      calm = sized(calm, w, h)
      over(front, s, since, shade, true, calm)
    }
    // Not on the canvas itself: a browser empties that before the first thing drawn on it, also after something was copied there.
    flat = sized(flat, w, h)
    copy(calm, flat)
    const [x0, y0, x1, y1] = boundsOf(s.cam.view, STRIPS_LIGHT.from, STRIPS_LIGHT.to, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, flat.to)
    gl.viewport(0, 0, w, h)
    if (x1 > x0 && y1 > y0) {
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(x0, y0, x1 - x0, y1 - y0)
      putBack(calm, { ...s, heat: 0 })
      gl.disable(gl.SCISSOR_TEST)
    }
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    shines(s)
    copy(flat, null)
  }

  /** All of it with the plain light at a share of the size, put up large: for a camera that moves. */
  function drawQuick (f: Frame, share: number) {
    const [w, h] = [Math.round(f.w * f.ratio), Math.round(f.h * f.ratio)]
    small = sized(small, Math.max(2, Math.round(w * share)), Math.max(2, Math.round(h * share)))
    draw(f, small.to, small.w, small.h, f.ratio * share, quick)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, small.to)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
    gl.blitFramebuffer(0, 0, small.w, small.h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /**
   * Draws each thing once, very small, one `next` each. Without a graphics chip a shader is built when it is first drawn
   * with, in one piece, and until it is done nothing on the page is put on the screen: so never two in a row.
   * 'first': what the first picture and a camera on its way need, the filament's shader only if there is any laid; 'rest':
   * what the kept picture and the frames over it need; 'page': with a graphics chip, on the page's own thread, all of it.
   */
  function * warm (f: Frame, what: 'first' | 'rest' | 'page'): Generator<void, void, void> {
    const s = scene({ ...f, head: 1, fresh: 1, nib: null, look: { ...f.look, plateSeen: 1, partSeen: 1, spool: true, strand: 1, rings: [], heights: null } })
    s.heat = 1
    bend(s.P.head[0], s.P.head[1], 0)
    const to = target(48, 48)
    const one = path()
    one.set(new Float32Array([90, 90, 0.2, 110, 90, 0.2]))
    const bead = (g: Programs) => {
      g.path({ ...s.lights, ...pathValues(s, one, s.cam.eye, 0.3), uNow: 0, uHigh: 0, uFresh: 0, uLit: 0 })
      one.draw(0, 1)
    }
    const things = (g: Programs): Array<() => void> => [
      () => room(s, g),
      () => { g.body({ ...s.lights, uFlip: 0, uPart: s.P.parts, uAcross: 0, uHeadSeen: 1, uPlateSeen: 1, uHeadBox: s.headBox }); m1.draw(0, 3000) },
      () => { g.hose({ ...s.lights, uFlip: 0 }); hoseMesh.draw(0, 300) },
      () => { g.thing({ ...s.lights, uFlip: 0, uSeen: 1, uAt: s.spoolAt }); spool.draw(0, 300) },
      ...(print.count || loose.count ? [() => bead(g)] : [])
    ]
    const over = (g: Programs): Array<() => void> => [
      () => { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); if (g === fine && quality === 'fine') takeBehind(48, 48); g.glass({ ...s.lights, uFlip: 0, uAt: s.P.glass, uHeadBox: s.headBox, uPx: 1, uK: 1, uWarm: f.look.edge }); glass.draw() },
      () => { halo({ ...s.lights, ...pathValues(s, one, s.cam.eye, 3.4), uNow: 0, uFresh: 1 }); one.draw(0, 1); clear(s, g, 1) }
    ]
    const run = function * (list: Array<() => void>, into: () => void) {
      for (const draw of list) {
        into()
        draw()
        gl.disable(gl.BLEND)
        gl.depthMask(true)
        yield
      }
    }
    const small = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.to)
      gl.viewport(0, 0, 48, 48)
      gl.enable(gl.DEPTH_TEST)
    }
    if (what === 'page') {
      // The canvas itself: a graphics chip builds a shader anew for each kind of picture it is drawn into.
      const canvas = () => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, 48, 48)
        backdrop(f)
      }
      yield * run([() => shadows(s, true, 0)], () => {})
      yield * run([...things(fine), ...over(fine), () => fans(s)], canvas)
    } else if (what === 'first') {
      small()
      backdrop(f)
      // The copying up at the end is built as well, and the fans.
      const up = () => {
        const large = target(96, 96)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to.to)
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, large.to)
        gl.blitFramebuffer(0, 0, 48, 48, 0, 0, 96, 96, gl.COLOR_BUFFER_BIT, gl.LINEAR)
        drop(large)
      }
      yield * run([...things(quick), over(quick)[0], () => clear(s, quick, 1), () => fans(s), up], small)
    } else {
      yield * run([() => shadows(s, false, 0), () => shadows(s, true, 0)], () => {})
      yield * run(things(fine), small)
      sizeOver(48, 48)
      const many = () => {
        small()
        gl.bindFramebuffer(gl.FRAMEBUFFER, over_!.to)
      }
      // Over the kept picture only what moves is drawn, not the room.
      const [, body, hose, thing, laid] = things(quick)
      yield * run([() => putBack(to, s), body, hose, thing, ...(laid ? [laid] : []), ...over(quick), () => fans(s)], many)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    drop(to)
  }

  // A point to ask for that is not the canvas's: reading the canvas between two frames would clear it.
  const pixel = new Uint8Array(4)
  const point = target(1, 1)
  /** Waits until everything asked for is drawn: only this tells how long it took. */
  function settle () {
    gl.bindFramebuffer(gl.FRAMEBUFFER, point.to)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  return {
    draw: (f: Frame, w: number, h: number) => draw(f, null, w, h, f.ratio),
    drawQuick,
    drawOver,
    drawStrips,
    keep,
    warm,
    setScreen,
    setPrint (positions: Float32Array | null) {
      const p = positions ?? new Float32Array(0)
      printLines = p
      print.set(p, stripSizes(p))
      heights = new Float32Array(p.length / 6)
      for (let i = 0; i < heights.length; i++) heights[i] = p[i * 6 + 5]
      setScreen(said)
    },
    setLoose: (positions: Float32Array, sizes: Float32Array) => {
      looseLines = positions
      loose.set(positions, sizes)
    },
    setNib (n: [V3, V3] | null) {
      nib.set(n ? new Float32Array([...n[0], ...n[1]]) : new Float32Array(0))
    },
    settle,
    /** How long it took to draw the turning spool anew, ms; 0 when that hasn't been done since this was last asked. */
    reelTook () {
      const ms = reelMs
      reelMs = 0
      return ms
    }
  }
}
