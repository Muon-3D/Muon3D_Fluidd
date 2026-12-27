// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
import { along, cross, dot, times, type Mat, type V3 } from './rig'

/**
 * The stage's camera, shared by the page (what is under the pointer, where a label goes) and by whatever draws. It looks
 * at `at` from `dist` away; `scale` is pixels per millimetre there, and that point sits at (x, y) on the stage.
 */
export interface Shot { at: V3, yaw: number, pitch: number, dist: number, scale: number, x: number, y: number }
export interface Camera { view: Mat, eye: V3, right: V3, up: V3, back: V3, w: number, h: number, fx: number, fy: number, x: number, y: number }

export function camera ({ at, yaw, pitch, dist, scale, x, y }: Shot, w: number, h: number): Camera {
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)]
  const back: V3 = [sy * cp, sp, cy * cp]
  const right: V3 = [cy, 0, -sy]
  const up = cross(back, right)
  const eye = along(at, back, dist)
  const view = new Float32Array([right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, eye), -dot(up, eye), -dot(back, eye), 1])
  const near = Math.max(20, dist * 0.3)
  const far = dist + 3000
  const fx = (2 * scale * dist) / w
  const fy = (2 * scale * dist) / h
  const proj = new Float32Array([fx, 0, 0, 0, 0, fy, 0, 0, 1 - (2 * x) / w, (2 * y) / h - 1, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0])
  return { view: times(proj, view), eye, right, up, back, w, h, fx, fy, x, y }
}

/** Where a point is on the stage, CSS pixels from its top left. */
export function project (cam: Camera, p: V3): { x: number, y: number } {
  const m = cam.view
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]
  return {
    x: ((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w + 1) * 0.5 * cam.w,
    y: (1 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w) * 0.5 * cam.h
  }
}

/** The line of sight through a point of the stage. */
export function sight (cam: Camera, sx: number, sy: number): { from: V3, dir: V3 } {
  const a = (sx - cam.x) / ((cam.fx * cam.w) / 2)
  const b = (cam.y - sy) / ((cam.fy * cam.h) / 2)
  return { from: cam.eye, dir: [0, 1, 2].map(i => cam.right[i] * a + cam.up[i] * b - cam.back[i]) as V3 }
}

/** The scale and place that fit these points into the stage with `fill` of it used, seen from there. */
export function fit (points: V3[], look: { at: V3, yaw: number, pitch: number, dist: number }, w: number, h: number, fill: number): Shot {
  const cam = camera({ ...look, scale: 1, x: 0, y: 0 }, w, h)
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const p of points) {
    const q = project(cam, p)
    x0 = Math.min(x0, q.x)
    x1 = Math.max(x1, q.x)
    y0 = Math.min(y0, q.y)
    y1 = Math.max(y1, q.y)
  }
  const scale = Math.min((w * fill) / (x1 - x0), (h * fill) / (y1 - y0))
  return { ...look, scale, x: w / 2 - ((x0 + x1) / 2) * scale, y: h / 2 - ((y0 + y1) / 2) * scale }
}

/** Where a box in the scene is in a picture of w by h pixels, counted from below: its edges, whole pixels, one to spare. */
export function boundsOf (view: Mat, from: V3, to: V3, w: number, h: number): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < 8; i++) {
    const [x, y, z] = [i & 1 ? to[0] : from[0], i & 2 ? to[1] : from[1], i & 4 ? to[2] : from[2]]
    const at = (row: number) => view[row] * x + view[row + 4] * y + view[row + 8] * z + view[row + 12]
    const d = at(3)
    // A corner beside or behind the camera has no place in the picture: all of it then.
    if (d <= 1e-3) return [0, 0, w, h]
    const [px, py] = [(at(0) / d * 0.5 + 0.5) * w, (at(1) / d * 0.5 + 0.5) * h]
    x0 = Math.min(x0, px)
    x1 = Math.max(x1, px)
    y0 = Math.min(y0, py)
    y1 = Math.max(y1, py)
  }
  const inside = (v: number, most: number) => Math.min(most, Math.max(0, v))
  return [inside(Math.floor(x0) - 1, w), inside(Math.floor(y0) - 1, h), inside(Math.ceil(x1) + 1, w), inside(Math.ceil(y1) + 1, h)]
}
