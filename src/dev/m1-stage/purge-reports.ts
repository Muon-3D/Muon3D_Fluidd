import { axesAt, type Example } from '@/services/m1-3d/look/clips/examples'
import type { MotionReport, Vec3 } from '@/services/m1-3d/motion'

/** Sample each move, including both sides of turns that take less than a frame at preview speed. */
export function purgeReports (example: Example) {
  const reports: Array<MotionReport & { used: number }> = []
  if (!example.purges) return reports
  let used = 0
  for (const { at, ms, e = 0 } of example.axes ?? []) {
    if (!ms) continue
    const a = axesAt(example, at)
    const b = axesAt(example, at + ms)
    const target: Vec3 = [b.x, b.y, b.z]
    const velocity = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * 1000 / ms
    const steps = Math.ceil(ms / 50)
    for (let i = 0; i <= steps; i++) {
      const t = at + ms * i / steps
      const { x, y, z } = axesAt(example, t)
      reports.push({ at: t, live: [x, y, z], target, velocity, extruderVelocity: e * 1000 / ms, used: used + e * i / steps, speedFactor: 1, filePosition: null })
    }
    used += e
  }
  return reports
}
