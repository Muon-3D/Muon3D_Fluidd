/**
 * The M1's own status lights, for the preview's stories: what the printer's two strips show, worked out as its firmware
 * does (led_effect.py and led-M1.cfg there), so that a story without a printer shows what a real one would. Live, the strips
 * come from the printer's own report, light by light; nothing of this is asked then.
 */
export type StatusLook = 'ready' | 'connected' | 'setup' | 'printing' | 'info' | 'warning' | 'error' | 'complete' | 'dark'
type Colour = readonly [number, number, number]

/** Lights on each strip, no. 1 at the back. */
export const LIGHTS = 40
/** From one look to the next, seconds: the new one comes up as the old one goes. The printing bar comes at once. */
const FADE = 0.25
/** The flash that says a part has been connected or taken off, seconds; then the look goes back to what was on record. */
export const FLASH = 0.5

const DARK: Colour = [0, 0, 0]
/** What is always on, and what breathes on top of that, once in `every` seconds. */
const BREATHS: Partial<Record<StatusLook, { base: Colour, more: Colour, every: number }>> = {
  ready: { base: [0.4, 0.3, 0.2], more: [0.2, 0.15, 0.1], every: 5 },
  info: { base: [0.4, 0.3, 0.2], more: [0.6, 0.45, 0.3], every: 1.5 },
  warning: { base: DARK, more: [1, 0.65, 0], every: 1.5 },
  error: { base: DARK, more: [1, 0, 0], every: 0.5 },
  complete: { base: [0.3, 0.5, 0.12], more: [0.3, 0.5, 0.12], every: 2.5 },
  connected: { base: [0.8, 0.6, 0.4], more: DARK, every: 1 },
  dark: { base: DARK, more: DARK, every: 1 }
}
/** A bar on each half, from the strip's end to its middle: what is always on, the bar and its tip on top of that. */
const BARS: Partial<Record<StatusLook, { base: Colour, bar: Colour, tip: Colour }>> = {
  setup: { base: [0.2, 0.15, 0.1], bar: [0.2, 0.15, 0.1], tip: [0.4, 0.3, 0.2] },
  printing: { base: [0.4, 0.3, 0.2], bar: [0.4, 0.3, 0.2], tip: [0.6, 0.45, 0.3] }
}

const plus = (a: Colour, b: Colour, k: number): Colour => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
/** The firmware's breath: 0 at its start, 1 in the middle, longer dark than bright. */
export const breathAt = (seconds: number, every: number) => Math.min(1, Math.max(0, (Math.exp(-Math.cos(seconds / every * Math.PI * 2)) - 0.367879) / 2.35040238))

/** One strip of a look, `seconds` after it came on; `progress` is the print's, 0 to 100. Without motion a breath stands at its middle. */
export function statusLight (look: StatusLook, seconds: number, progress = 0, moves = true): Colour[] {
  const breath = BREATHS[look]
  if (breath) return Array(LIGHTS).fill(plus(breath.base, breath.more, moves ? breathAt(seconds, breath.every) : 0.5))
  const { base, bar, tip } = BARS[look]!
  const half = LIGHTS / 2
  /** The light at the bar's tip after so many whole per cent; before the first there is none. */
  const reaches = (percent: number) => percent < 1 ? -1 : Math.floor(Math.min(100, percent) / 101 * half)
  const at = (light: number, end: number) => light < end ? plus(base, bar, 1) : light === end ? plus(base, tip, 1) : base
  const [whole, part] = [Math.floor(progress), progress % 1]
  const side = Array.from({ length: half }, (_, i): Colour => {
    const [a, b] = [at(i, reaches(whole)), at(i, reaches(whole + 1))]
    return part ? [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * part) as unknown as Colour : a
  })
  return [...side, ...side.slice().reverse()]
}

/** When which look comes on, ms from a story's start; null: the printer says nothing about its lights. */
export type Lights = ReadonlyArray<{ at: number, look: StatusLook | null, /** The print's progress, 0 to 100; it may go on from here. */ progress?: number, perSecond?: number }>

/** The look that is on `at` ms into a story; null: nothing is known of it. */
export const lookAt = (lights: Lights, at: number) => lights.filter(l => l.at <= at).pop()?.look ?? null

/** Both strips `at` ms into a story, or null for as long as nothing is known of them. */
export function lightsAt (lights: Lights, at: number, moves = true): { left: number[][] | null, right: number[][] | null } {
  const now = lights.reduce((found, l, i) => l.at <= at ? i : found, -1)
  const one = (i: number) => {
    const l = lights[i]
    const seconds = (at - l.at) / 1000
    return l.look && statusLight(l.look, seconds, Math.min(100, (l.progress ?? 0) + (l.perSecond ?? 0) * seconds), moves)
  }
  const strip = now < 0 ? null : one(now)
  if (!strip) return { left: null, right: null }
  const k = (at - lights[now].at) / 1000 / FADE
  const was = moves && now > 0 && k < 1 && lights[now].look !== 'printing' ? one(now - 1) : null
  const both = strip.map((c, i) => [0, 1, 2].map(n => was ? was[i][n] * (1 - k) + c[n] * k : c[n]))
  return { left: both, right: both }
}
