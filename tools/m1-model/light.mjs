#!/usr/bin/env node
/* eslint-disable */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
/**
 * Turns the accurate M1 (m1-accurate.glb beside this file, 418,000 triangles) into the light M1 the live view draws:
 *
 *   cd tools/m1-model && RAYS=160 node light.mjs ../../src/assets/m1 0.14 m1-look
 *
 * It drops what the view draws by rule (lead screw, hose), simplifies each part to an error in millimetres, gives large
 * faces the say over their normals, and works out for every point how open it is and towards where, with rays against the
 * full model. README.md describes the file it writes.
 *
 * Needs (not repo dependencies; install them somewhere outside and link that node_modules beside this file):
 *   npm i @gltf-transform/core @gltf-transform/extensions draco3dgltf meshoptimizer three three-mesh-bvh
 */
import fs from 'node:fs'
import zlib from 'node:zlib'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import draco3d from 'draco3dgltf'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'

const [OUT = 'out', ERR = '0.12', NAME = 'm1'] = process.argv.slice(2)
const err = +ERR
const SEP = '|'
await MeshoptSimplifier.ready
MeshoptSimplifier.useExperimentalFeatures = true
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() })
const doc = await io.read('m1-accurate.glb')
const PART = { base: 0, arm: 1, z: 2, gantry: 3, head: 4, knob: 5, belt: 6, plugA: 7, plugB: 8, lever: 9, clip: 10 }
const partOf = (n) => {
  for (let p = n; p; p = p.getParentNode?.()) {
    const s = p.getName()
    if (/Glass$|Hose|Decals|Panel_Screen/.test(s)) return null
    if (s === 'M1_Z_Stage') return 'z'
    if (s === 'M1_Arm') return 'arm'
    if (s === 'M1_X_Carriage') return 'head'
    if (s === 'M1_Y_Gantry') return 'gantry'
    if (s === 'M1_Knob') return 'knob'
    if (s === 'M1_Belt') return 'belt'
    if (s === 'M1_Base') return 'base'
  }
  return null
}
// Materials, folded into a few kinds the shader knows.
const KIND = { alu: 0, alu2: 1, chrome: 2, black: 3, rubber: 4, milk: 5, brass: 6, frost: 7, void: 8, white: 9, orange: 10 }
const kindOf = (m) => {
  const n = m.getName(),
    c = m.getBaseColorFactor(),
    met = m.getMetallicFactor() > 0.5,
    r = m.getRoughnessFactor()
  if (/Backing/.test(n)) return 'void'
  if (/Frost/.test(n)) return 'frost'
  if (/Diffuser/.test(n)) return 'milk'
  if (/Warning$/.test(n) || /1.00_0.40_0.00|1.00_0.62_0.25/.test(n)) return 'orange'
  if (/1.00_0.82_0.14/.test(n)) return 'brass'
  if (met && r < 0.15) return 'chrome'
  if (met && r < 0.3) return 'alu2'
  if (met) return r > 0.6 ? 'alu' : 'alu2'
  const l = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2]
  if (l < 0.02) return 'rubber'
  if (l < 0.06) return 'black'
  if (l < 0.35) return 'rubber'
  return 'white'
}
const soup = {} // part|kind -> {pos, nor}
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh()
  if (!mesh) continue
  const part = partOf(n)
  if (!part) continue
  const w = new THREE.Matrix4().fromArray(n.getWorldMatrix())
  const nm = new THREE.Matrix3().getNormalMatrix(w)
  for (const p of mesh.listPrimitives()) {
    const k = kindOf(p.getMaterial())
    // The hose's two connectors come off with the hose.
    const own = /0.04_0.04_0.04_m0.0_r0.50/.test(p.getMaterial().getName()) ? ({ head: 'plugA', base: 'plugB' }[part] ?? part) : part
    const key = `${own}|${k}`
    soup[key] ??= { part: own, kind: k, pos: [], nor: [], idx: [] }
    const s = soup[key]
    const P = p.getAttribute('POSITION'),
      N = p.getAttribute('NORMAL'),
      I = p.getIndices().getArray()
    const at = s.pos.length / 3,
      v = new THREE.Vector3(),
      a = []
    for (let i = 0; i < P.getCount(); i++) {
      P.getElement(i, a)
      v.fromArray(a).applyMatrix4(w)
      s.pos.push(v.x, v.y, v.z)
      if (N) {
        N.getElement(i, a)
        v.fromArray(a).applyMatrix3(nm).normalize()
        s.nor.push(v.x, v.y, v.z)
      } else s.nor.push(0, 0, 0)
    }
    for (const i of I) s.idx.push(at + i)
  }
}
// ---- cut away what is drawn better by the page: the lead screw, and everything inside
const tri = (s, i) => [0, 1, 2].map((k) => s.idx[i + k])
const cut = (key, test) => {
  const s = soup[key],
    keep = []
  let n = 0
  for (let i = 0; i < s.idx.length; i += 3) {
    const t = tri(s, i),
      c = [0, 1, 2].map((a) => (s.pos[t[0] * 3 + a] + s.pos[t[1] * 3 + a] + s.pos[t[2] * 3 + a]) / 3)
    if (test(c)) n++
    else keep.push(...t)
  }
  s.idx = keep
  return n
}
// ---- the lead screw is a plain cylinder; the shader cuts its thread
{
  const s = soup['arm|chrome']
  const near = []
  for (let i = 0; i < s.pos.length; i += 3)
    if (Math.hypot(s.pos[i] + 24.1, s.pos[i + 2] + 119.6) < 4.6 && s.pos[i + 1] > -60 && s.pos[i + 1] < 60) near.push(Math.hypot(s.pos[i] + 24.1, s.pos[i + 2] + 119.6))
  near.sort((a, b) => a - b)
  console.log('screw radius', near[0], near[near.length >> 1], near.at(-1), near.length)
  console.log(
    'screw tris cut',
    cut('arm|chrome', (c) => Math.hypot(c[0] + 24.1, c[2] + 119.6) < 4.6),
  )
  const R = near.at(-1) ?? 4,
    seg = 20
  const g = new THREE.CylinderGeometry(R, R, 214, seg, 24, true)
  g.translate(-24.1, -112 + 107, -119.6)
  soup['arm|screw'] = { part: 'arm', kind: 'screw', pos: [...g.attributes.position.array], nor: [...g.attributes.normal.array], idx: [...g.index.array], raw: true }
  KIND.screw = 11
}
// The name engraved on the plate's clip is finer than the view shows, and its floor is missing: simplified, it left a hole in
// the clip's top. The top is one plane again: every opening in it that isn't its outline is filled.
{
  const s = soup['z|alu']
  const TOP = 8.16
  const key = (i) => [s.pos[i * 3], s.pos[i * 3 + 2]].map((v) => Math.round(v * 200)).join()
  const at = new Map()
  const edges = new Map()
  for (let i = 0; i < s.idx.length; i += 3) {
    const t = tri(s, i)
    if (!t.every((v) => Math.abs(s.pos[v * 3 + 1] - TOP) < 0.02 && s.pos[v * 3 + 2] > -104)) continue
    t.forEach((v, k) => {
      const [a, b] = [key(v), key(t[(k + 1) % 3])]
      at.set(a, v)
      if (edges.get(b)?.has(a)) edges.get(b).delete(a)
      else edges.set(a, (edges.get(a) ?? new Set()).add(b))
    })
  }
  const loops = []
  for (const [from] of edges)
    while (edges.get(from).size) {
      const loop = [from]
      for (let a = from; ; ) {
        const b = [...edges.get(a)][0]
        if (b === undefined) break
        edges.get(a).delete(b)
        if (b === from) break
        loop.push((a = b))
      }
      loops.push(loop)
    }
  const long = (l) => l.reduce((sum, a, i) => sum + Math.hypot(...[0, 2].map((k) => s.pos[at.get(a) * 3 + k] - s.pos[at.get(l[(i + 1) % l.length]) * 3 + k])), 0)
  loops.sort((a, b) => long(b) - long(a))
  let n = 0
  const box = [1e9, -1e9, 1e9, -1e9]
  for (const loop of loops.slice(1)) {
    if (loop.length < 3) continue
    const pts = loop.map((a) => new THREE.Vector2(s.pos[at.get(a) * 3], s.pos[at.get(a) * 3 + 2]))
    for (const q of pts) box.splice(0, 4, Math.min(box[0], q.x), Math.max(box[1], q.x), Math.min(box[2], q.y), Math.max(box[3], q.y))
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
      const v = f.map((k) => at.get(loop[k]))
      // Facing up, like the rest of it.
      const up = (pts[f[1]].x - pts[f[0]].x) * (pts[f[2]].y - pts[f[0]].y) - (pts[f[2]].x - pts[f[0]].x) * (pts[f[1]].y - pts[f[0]].y) < 0
      for (const q of up ? v : [v[0], v[2], v[1]]) {
        s.idx.push(s.pos.length / 3)
        s.pos.push(s.pos[q * 3], TOP, s.pos[q * 3 + 2])
        s.nor.push(0, 1, 0)
      }
      n++
    }
  }
  // What stands in the openings, under the new top.
  const inside = (c) => c[1] > 7.5 && c[1] < TOP - 0.05 && c[0] > box[0] - 0.05 && c[0] < box[1] + 0.05 && c[2] > box[2] - 0.05 && c[2] < box[3] + 0.05
  // One black triangle is all that is left of the name itself. It lies in the top, and takes its metal.
  const b = soup['z|black']
  const name = (c) => c[1] > 7.5 && c[1] < 9 && c[2] > -90
  for (let i = 0; i < b.idx.length; i += 3) {
    const t = tri(b, i)
    if (!name([0, 1, 2].map((a) => (b.pos[t[0] * 3 + a] + b.pos[t[1] * 3 + a] + b.pos[t[2] * 3 + a]) / 3))) continue
    for (const v of t) {
      s.idx.push(s.pos.length / 3)
      s.pos.push(b.pos[v * 3], TOP, b.pos[v * 3 + 2])
      s.nor.push(0, 1, 0)
    }
  }
  cut('z|black', name)
  console.log('the clip’s top:', loops.length - 1, 'openings,', n, 'triangles; under it', cut('z|alu', inside), cut('z|black', inside))
}
// The model has nothing behind the hose's connector. The head's corner is closed, a hair inside its own wall.
{
  const line = [[8, 84.4]]
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI / 2 + (i / 10) * (Math.PI / 2)
    line.push([-7.6 + 12 * Math.cos(a), 72.4 + 12 * Math.sin(a)])
  }
  line.push([-19.6, 66])
  const pos = []
  const nor = []
  const idx = []
  line.forEach(([x, z], i) => {
    const a = line[Math.max(0, i - 1)]
    const b = line[Math.min(line.length - 1, i + 1)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    for (const y of [-76.1, -90, -104.6]) {
      pos.push(x, y, z)
      nor.push((b[1] - a[1]) / l, 0, -(b[0] - a[0]) / l)
    }
    if (i) for (const k of [0, 1]) idx.push(i * 3 - 3 + k, i * 3 + k, i * 3 - 2 + k, i * 3 - 2 + k, i * 3 + k, i * 3 + 1 + k)
  })
  soup['head|corner'] = { part: 'head', kind: 'alu', pos, nor, idx, raw: true }
}
// The spine's black back is one flat sheet; the tongue behind its foot, which the filament hooks into, stays.
{
  console.log(
    'back cut',
    cut('arm|black', (c) => c[2] < -130.2 && c[2] > -133.5 && Math.abs(c[0]) < 15),
  )
  const g = new THREE.BoxGeometry(28.8, 249.6, 1.7)
  g.translate(0, -15.5, -131.25)
  soup['arm|sheet'] = { part: 'arm', kind: 'rubber', pos: [...g.attributes.position.array], nor: [...g.attributes.normal.array], idx: [...g.index.array], raw: true }
}
// The lever that locks the spine turns by itself.
{
  const s = soup['arm|black'],
    own = (c) => c[2] > -131 && c[2] < -123.6 && c[1] > -118.5 && c[1] < -94.5 && c[0] > -16
  soup['lever|black'] = { ...s, part: 'lever', idx: s.idx.slice() }
  cut('lever|black', (c) => !own(c))
  console.log('lever', soup['lever|black'].idx.length / 3, cut('arm|black', own))
}
// The plate's clip comes off with the plate: two jaws on the glass, the cross pin that hooks into the carriage, and all that
// is screwed to them. They are pieces of their own in the model, so they are told by where the whole of a piece lies: in
// front of the carriage and no higher than the clip. The socket under the hooks reaches back into the carriage, and stays.
{
  const keys = Object.keys(soup).filter((k) => k.startsWith('z|'))
  const ids = new Map()
  const up = []
  const root = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]]
    return i
  }
  const id = (s, i) => {
    const k = [0, 1, 2].map((a) => Math.round(s.pos[i * 3 + a] * 50)).join()
    if (!ids.has(k)) ids.set(k, up.push(up.length) - 1)
    return ids.get(k)
  }
  const each = (f) => {
    for (const k of keys) for (let i = 0; i < soup[k].idx.length; i += 3) f(soup[k], tri(soup[k], i), k)
  }
  each((s, t) => {
    const [a, b, c] = t.map((i) => id(s, i))
    up[root(a)] = root(b)
    up[root(b)] = root(c)
  })
  const box = new Map()
  each((s, t) => {
    const r = root(id(s, t[0]))
    if (!box.has(r)) box.set(r, [1e9, -1e9, 1e9, -1e9])
    const b = box.get(r)
    for (const i of t) {
      const [y, z] = [s.pos[i * 3 + 1], s.pos[i * 3 + 2]]
      b[0] = Math.min(b[0], y)
      b[1] = Math.max(b[1], y)
      b[2] = Math.min(b[2], z)
      b[3] = Math.max(b[3], z)
    }
  })
  const own = new Set([...box].filter(([, b]) => b[0] > -8.8 && b[1] < 8.6 && b[2] > -104.7 && b[3] < -65).map(([r]) => r))
  let n = 0
  for (const k of keys) {
    const s = soup[k]
    const stay = []
    const go = []
    for (let i = 0; i < s.idx.length; i += 3) {
      const t = tri(s, i)
      ;(own.has(root(id(s, t[0]))) ? go : stay).push(...t)
    }
    if (!go.length) continue
    soup[k.replace('z|', 'clip|')] = { ...s, part: 'clip', idx: go }
    s.idx = stay
    n += go.length / 3
  }
  console.log('clip', own.size, 'pieces', n)
}
// What closes the connectors from behind goes with them.
for (const [from, to, test] of [
  ['head|void', 'plugA|void', (c) => c[2] > 77],
  ['base|void', 'plugB|void', (c) => c[2] - c[0] > 143 && c[2] > 50 && c[2] < 102 && c[0] < -60],
]) {
  const s = soup[from]
  soup[to] = { ...s, part: to.split('|')[0], idx: s.idx.slice() }
  cut(to, (c) => !test(c))
  console.log(to, soup[to].idx.length / 3, cut(from, test))
}
const weld = (s) => {
  const map = new Map(),
    pos = [],
    nor = [],
    idx = []
  for (const i of s.idx) {
    const p = [0, 1, 2].map((k) => s.pos[i * 3 + k]),
      n = [0, 1, 2].map((k) => s.nor[i * 3 + k])
    const key = p.map((v) => Math.round(v * 200)).join() + SEP + n.map((v) => Math.round(v * 6)).join()
    let j = map.get(key)
    if (j === undefined) {
      j = pos.length / 3
      map.set(key, j)
      pos.push(...p)
      nor.push(...n)
    }
    idx.push(j)
  }
  const out = []
  for (let i = 0; i < idx.length; i += 3) if (idx[i] !== idx[i + 1] && idx[i + 1] !== idx[i + 2] && idx[i] !== idx[i + 2]) out.push(idx[i], idx[i + 1], idx[i + 2])
  return { ...s, pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint32Array(out) }
}
const FACTOR = {
  'lever|black': 1.5,
  'plugA|void': 5,
  'plugB|void': 5,
  'belt|rubber': 2.2,
  'arm|black': 2.5,
  'arm|alu2': 1.5,
  'gantry|chrome': 2.2,
  'gantry|black': 4,
  'z|rubber': 5,
  'z|white': 8,
  'arm|white': 14,
  'base|void': 14,
  'head|void': 14,
  'arm|void': 14,
  'z|void': 14,
  'gantry|void': 14,
  'gantry|white': 8,
  'base|frost': 0.3,
  'base|rubber': 4,
  'arm|rubber': 3,
  'knob|black': 0.6,
  'head|rubber': 1.6,
  'z|chrome': 3,
  'z|alu2': 2.4,
  'arm|chrome': 2.6,
  'base|white': 7,
  'base|chrome': 2,
  'z|black': 2.5,
}
/** The clip was made with the carriage, and is simplified as it. */
const factor = (key) => FACTOR[key.replace('clip|', 'z|')] ?? 1
const parts = []
for (const [key, s0] of Object.entries(soup)) {
  if (!s0.idx.length) continue
  const s = weld(s0)
  let idx = s.idx
  if (/^belt/.test(key)) {
    // Toothed belts: only their band matters. Shape first, then normals from the shape.
    const m = new Map(),
      pos = [],
      ix = []
    for (const i of s.idx) {
      const k = [0, 1, 2].map((a) => Math.round(s.pos[i * 3 + a] * 40)).join()
      if (!m.has(k)) {
        m.set(k, pos.length / 3)
        pos.push(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2])
      }
      ix.push(m.get(k))
    }
    const P = new Float32Array(pos)
    const near = Array.from({ length: pos.length / 3 }, () => new Set())
    for (let i = 0; i < ix.length; i += 3)
      for (let k = 0; k < 3; k++) {
        near[ix[i + k]].add(ix[i + ((k + 1) % 3)])
        near[ix[i + k]].add(ix[i + ((k + 2) % 3)])
      }
    for (let round = 0; round < 9; round++) {
      const old = P.slice()
      near.forEach((set, i) => {
        if (!set.size) return
        const m = [0, 0, 0]
        for (const j of set) for (let k = 0; k < 3; k++) m[k] += old[j * 3 + k]
        for (const k of [0, 1, 2]) P[i * 3 + k] = old[i * 3 + k] * 0.4 + (m[k] / set.size) * 0.6
      })
    }
    const [r] = MeshoptSimplifier.simplify(new Uint32Array(ix), P, 3, 3, err * factor(key), ['ErrorAbsolute', 'Prune'])
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(P, 3))
    g.setIndex([...r])
    g.computeVertexNormals()
    const w = { pos: P, nor: g.attributes.normal.array, idx: r }
    parts.push({ key, part: s.part, kind: s.kind, pos: w.pos, nor: w.nor, idx: w.idx, was: s0.idx.length / 3 })
    continue
  }
  if (!s0.raw) {
    const e = err * factor(key)
    // Small loose bits vanish by themselves; normals keep the creases.
    ;[idx] = MeshoptSimplifier.simplifyWithAttributes(s.idx, s.pos, 3, s.nor, 3, Array(3).fill(e / MeshoptSimplifier.getScale(s.pos, 3) / +(process.env.NT || 0.35)), null, 3, e, [
      'ErrorAbsolute',
      'Prune',
    ])
  }
  parts.push({ key, part: s.part, kind: s.kind, pos: s.pos, nor: s.nor, idx, was: s0.idx.length / 3 })
}
// ---- normals again, from the simplified shape: large faces win over small bevels, so flat things stay flat
for (const p of parts) {
  if (p.kind === 'screw' || p.kind === 'void') continue
  const T = p.idx.length / 3,
    F = [],
    at = new Map(),
    key = (i) => [0, 1, 2].map((k) => Math.round(p.pos[i * 3 + k] * 200)).join()
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3()
  // A triangle with no area has no say.
  for (let t = 0; t < T; t++) {
    const [i, j, k] = [p.idx[t * 3], p.idx[t * 3 + 1], p.idx[t * 3 + 2]]
    a.fromArray(p.pos, i * 3)
    b.fromArray(p.pos, j * 3).sub(a)
    c.fromArray(p.pos, k * 3).sub(a)
    const n = new THREE.Vector3().crossVectors(b, c),
      area = n.length()
    n.multiplyScalar(1 / (area || 1))
    F.push({ n, area })
    for (const v of [i, j, k]) {
      const s = key(v)
      if (!at.has(s)) at.set(s, [])
      at.get(s).push(t)
    }
  }
  const pos = [],
    nor = [],
    idx = [],
    limit = Math.cos(((/belt/.test(p.key) ? 60 : 42) * Math.PI) / 180)
  const group = new Map()
  for (const [s, list] of at) {
    const G = []
    for (const f of [...new Set(list)].sort((x, y) => F[y].area - F[x].area)) {
      let g = G.find((g) => g.seed.dot(F[f].n) > limit)
      if (!g) {
        g = { seed: F[f].n, n: new THREE.Vector3() }
        G.push(g)
      }
      g.n.addScaledVector(F[f].n, F[f].area + 1e-6)
      group.set(s + SEP + f, g)
    }
    for (const g of G)
      if (g.n.lengthSq() < 1e-14) g.n.set(0, 1, 0)
      else g.n.normalize()
  }
  const id = new Map()
  for (let t = 0; t < T; t++)
    for (let q = 0; q < 3; q++) {
      const v = p.idx[t * 3 + q],
        g = group.get(key(v) + SEP + t)
      if (!id.has(g)) {
        id.set(g, pos.length / 3)
        pos.push(p.pos[v * 3], p.pos[v * 3 + 1], p.pos[v * 3 + 2])
        nor.push(g.n.x, g.n.y, g.n.z)
      }
      idx.push(id.get(g))
    }
  p.pos = pos
  p.nor = nor
  p.idx = idx
}
// ---- compact, then split long edges so that the baked shade has somewhere to live
const MAXE = { lever: 12, plugA: 12, plugB: 12, base: 12, arm: 20, head: 10, gantry: 30, z: 14, clip: 14, knob: 99, belt: 60 }
const mesh = []
for (const p of parts) {
  let V = [],
    I = [],
    map = new Map()
  for (const i of p.idx) {
    if (!map.has(i)) {
      map.set(i, V.length)
      V.push([p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2], p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]])
    }
    I.push(map.get(i))
  }
  const lim = (MAXE[p.part] * (err > 0.2 ? 1.6 : 1)) ** 2
  const can = !/void|belt|screw|milk/.test(p.key)
  for (let round = 0; can && round < 8; round++) {
    const mid = new Map(),
      out = []
    let did = false
    // Slivers need no more points along them: an edge is split only beside a triangle that is wide enough.
    const wide = new Map(),
      ek = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a)
    for (let i = 0; i < I.length; i += 3) {
      const t = [I[i], I[i + 1], I[i + 2]],
        l = [0, 1, 2].map((k) => Math.sqrt((V[t[k]][0] - V[t[(k + 1) % 3]][0]) ** 2 + (V[t[k]][1] - V[t[(k + 1) % 3]][1]) ** 2 + (V[t[k]][2] - V[t[(k + 1) % 3]][2]) ** 2))
      const h = (l[0] + l[1] + l[2]) / 2,
        area = Math.sqrt(Math.max(0, h * (h - l[0]) * (h - l[1]) * (h - l[2]))),
        alt = (2 * area) / Math.max(...l)
      for (let k = 0; k < 3; k++) {
        const e = ek(t[k], t[(k + 1) % 3])
        wide.set(e, Math.max(wide.get(e) ?? 0, alt))
      }
    }
    const L = (a, b) => (V[a][0] - V[b][0]) ** 2 + (V[a][1] - V[b][1]) ** 2 + (V[a][2] - V[b][2]) ** 2
    const m = (a, b) => {
      const k = a < b ? a * 1e7 + b : b * 1e7 + a
      if (!mid.has(k)) {
        const v = V[a].map((x, i) => (x + V[b][i]) / 2),
          l = Math.hypot(v[3], v[4], v[5]) || 1
        v[3] /= l
        v[4] /= l
        v[5] /= l
        mid.set(k, V.length)
        V.push(v)
      }
      return mid.get(k)
    }
    for (let i = 0; i < I.length; i += 3) {
      const t = [I[i], I[i + 1], I[i + 2]]
      const e = [
        [t[0], t[1]],
        [t[1], t[2]],
        [t[2], t[0]],
      ].map(([a, b]) => L(a, b) > lim && wide.get(ek(a, b)) > 3)
      const n = e.filter(Boolean).length
      if (!n) {
        out.push(...t)
        continue
      }
      did = true
      const [a, b, c] = t
      if (n === 3) {
        const x = m(a, b),
          y = m(b, c),
          z = m(c, a)
        out.push(a, x, z, x, b, y, z, y, c, x, y, z)
        continue
      }
      // rotate so that the unsplit edges come last
      let r = [a, b, c],
        f = e
      while (!(n === 1 ? f[0] : f[0] && f[1])) {
        r = [r[1], r[2], r[0]]
        f = [f[1], f[2], f[0]]
      }
      if (n === 1) {
        const x = m(r[0], r[1])
        out.push(r[0], x, r[2], x, r[1], r[2])
      } else {
        const x = m(r[0], r[1]),
          y = m(r[1], r[2])
        out.push(x, r[1], y, r[0], x, y, r[0], y, r[2])
      }
    }
    I = out
    if (!did) break
  }
  mesh.push({ ...p, V, I })
  console.log(p.key.padEnd(16), 'from', p.was, 'to', p.idx.length / 3, 'split', I.length / 3, 'verts', V.length)
}
// ---- shade: how open each point is, and towards where. Fitted as c0 + c.dir over the half sphere.
const geoOf = (names) => {
  const pos = [],
    idx = []
  for (const s of Object.values(soup)) {
    if (!names.includes(s.part)) continue
    const at = pos.length / 3
    for (const v of s.pos) pos.push(v)
    for (const i of s.idx) idx.push(at + i)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
  g.setIndex(idx)
  return new MeshBVH(g)
}
const OCC = {
  lever: ['lever'],
  plugA: ['plugA', 'head'],
  plugB: ['plugB', 'base'],
  base: ['base', 'plugB'],
  arm: ['arm'],
  z: ['z', 'clip'],
  clip: ['clip', 'z'],
  gantry: ['gantry', 'base'],
  head: ['head', 'plugA'],
  knob: ['base'],
  belt: ['base'],
}
const RAYS = +(process.env.RAYS || 160),
  GROUND = -156.4
const sph = Array.from({ length: RAYS * 2 }, (_, i) => {
  const y = 1 - (2 * i + 1) / (RAYS * 2),
    r = Math.sqrt(1 - y * y),
    a = i * 2.399963
  return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a))
})
const cache = {}
const t0 = Date.now()
for (const p of mesh) {
  cache[OCC[p.part].join()] ??= geoOf(OCC[p.part])
  const bvh = cache[OCC[p.part].join()]
  const ray = new THREE.Ray(),
    N = new THREE.Vector3()
  p.vis = p.V.map((v) => {
    N.set(v[3], v[4], v[5])
    if (p.kind === 'void') return [0, 0, 0, 0]
    ray.origin.set(v[0], v[1], v[2]).addScaledVector(N, 0.35)
    let n = 0,
      s = 0
    const b = new THREE.Vector3(),
      all = []
    for (const d of sph) {
      const c = d.dot(N)
      if (c < 0.02) continue
      n++
      ray.direction.copy(d)
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, 170)
      const ground = d.y < 0 ? (GROUND - ray.origin.y) / d.y : 1e9
      let o = hit ? Math.min(1, (hit.distance / 170) ** 1.5) : 1
      // The table is dark but not black.
      if (!hit && ground < 170) o = 0.35 + 0.65 * (ground / 170)
      s += o
      b.addScaledVector(d, o)
      all.push([d, o])
    }
    // least squares on the half sphere, in the frame of the normal: E[1]=1, E[c]=1/2, E[c²]=1/3, E[t²]=1/3
    const m0 = s / n,
      mv = b.multiplyScalar(1 / n),
      mc = mv.dot(N)
    const cn = (mc - m0 / 2) / (1 / 3 - 1 / 4),
      c0 = m0 - cn / 2
    const tan = mv.clone().addScaledVector(N, -mc).multiplyScalar(3)
    const c = tan.addScaledVector(N, cn)
    return [c0, c.x, c.y, c.z].map((x) => (Number.isFinite(x) ? x : 0))
  })
}
console.log('shade', Date.now() - t0, 'ms')
// ---- pack
const order = Object.keys(PART)
mesh.sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part))
let V = [],
  I = []
for (const p of mesh) {
  const at = V.length
  p.V.forEach((v, i) => {
    V.push([...v, ...p.vis[i], PART[p.part] * 16 + KIND[p.kind]])
  })
  for (const i of p.I) I.push(at + i)
}
const idx = new Uint32Array(I)
const [remap, unique] = MeshoptEncoder.reorderMesh(idx, true, true)
{
  const W = new Array(unique)
  remap.forEach((to, from) => {
    if (to !== 0xffffffff) W[to] = V[from]
  })
  V = W
}
// Steps per millimetre, for a normal's two numbers, and for the shade's four. Coarser for phones: err above 0.2.
const Q = err > 0.2 ? 16 : 25
const NB = err > 0.2 ? 50 : 90
const SB = err > 0.2 ? 13 : 21
const oct = (n) => {
  const s = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) || 1
  let x = n[0] / s,
    y = n[1] / s
  if (n[2] < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
  return [x, y].map((v) => Math.round(v * NB))
}
const cl = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v)))
const C = V.map((v) => [...v.slice(0, 3).map((x) => cl(x * Q, -16383, 16383)), ...oct(v.slice(3, 6)), ...[6, 7, 8, 9].map((k) => cl(v[k] * SB, -31, 31)), v[10]])
// Every vertex is first met in a triangle. It is guessed from the two corners already known, and only the miss is kept.
const planes = Array.from({ length: 13 }, () => new Uint8Array(V.length))
{
  let top = 0
  for (let t = 0; t < idx.length; t += 3)
    for (let q = 0; q < 3; q++) {
      const v = idx[t + q]
      if (v !== top) continue
      top++
      const known = [idx[t + ((q + 1) % 3)], idx[t + ((q + 2) % 3)]].filter((x) => x < v)
      const a = known[0] ?? v - 1
      const near = a >= 0 ? C[a] : new Array(10).fill(0)
      const g = near.slice()
      if (known.length === 2) {
        // The corner across the shared edge, among the last few triangles.
        for (let u = t - 3; u >= 0 && u > t - 27; u -= 3) {
          const w = [idx[u], idx[u + 1], idx[u + 2]]
          if (!w.includes(known[0]) || !w.includes(known[1])) continue
          const o = C[w.find((x) => x !== known[0] && x !== known[1])]
          if (!o) continue
          for (let k = 0; k < 3; k++) g[k] = C[known[0]][k] + C[known[1]][k] - o[k]
          break
        }
      }
      C[v].forEach((x, k) => {
        let d = x - g[k]
        if (k < 3) {
          d = (d << 16) >> 16
          d = ((d << 1) ^ (d >> 31)) & 0xffff
          planes[k * 2][v] = d & 255
          planes[k * 2 + 1][v] = d >> 8
        } else {
          d = (d << 24) >> 24
          planes[k + 3][v] = k === 9 ? x : ((d << 1) ^ (d >> 31)) & 255
        }
      })
    }
  if (top !== V.length) throw new Error('order')
}
// indices as steps back from the newest vertex
const bytes = []
{
  let top = 0
  for (const i of idx) {
    let d = top - i
    if (i === top) top++
    while (d > 127) {
      bytes.push((d & 127) | 128)
      d >>= 7
    }
    bytes.push(d)
  }
}
const head = new Uint32Array([V.length, idx.length, bytes.length, Q, NB, SB])
const raw = Buffer.concat([Buffer.from(head.buffer), ...planes.map((p) => Buffer.from(p)), Buffer.from(bytes)])
const z = zlib.deflateRawSync(raw, { level: 9, memLevel: 9 })
fs.writeFileSync(`${OUT}/${NAME}.bin`, z)
console.log(NAME, 'verts', V.length, 'tris', idx.length / 3, 'raw', raw.length, 'packed', z.length)
