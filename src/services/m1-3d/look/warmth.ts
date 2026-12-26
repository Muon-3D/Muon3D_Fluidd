/**
 * What the stage shows of heat, only ever from what the printer reports: the nozzle glows by its temperature, the glass's
 * edge warms with the plate and breathes while it is still on its way to its target. Nothing reported: no glow.
 */
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** The nozzle's glow, 0 to 1: nothing at hand-warm, all of it at printing heat. */
export const nozzleGlow = (celsius: number | null | undefined): number => celsius ? smooth(45, 225, celsius) : 0

/** How warm the plate looks, 0 to 1. */
export const plateWarmth = (celsius: number | null | undefined): number => celsius ? smooth(32, 95, celsius) : 0

/** Whether a heater is still on its way up (as live-state.ts counts it). */
export const warming = (celsius: number, target: number): boolean => target > 0 && celsius < target - 2

/** One breath takes this long, ms. */
export const BREATH_MS = 3600
/** Where in a breath `now` is, 0 to 1 and back. */
export const breath = (now: number): number => 0.5 - 0.5 * Math.cos((now / BREATH_MS) * Math.PI * 2)

/** The light in the glass's edge, linear: amber by the plate's warmth, and with the breath while it heats. */
export function edgeLight (warmth: number, heating: boolean, breathing: number, day: boolean): [number, number, number] {
  const k = warmth * 0.34 + (heating ? 0.12 + 0.46 * breathing : 0)
  return day ? [k * 1.5, k * 0.42, k * 0.03] : [k * 1.2, k * 0.42, k * 0.06]
}
