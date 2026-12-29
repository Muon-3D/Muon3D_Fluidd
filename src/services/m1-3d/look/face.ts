// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
import { START_STEPS, type ScreenState } from '../live-state'

/** The base's round screen: the machine's Home, a ring of six with what the printer is doing in the middle, in the panel's own light colours. */
const ICONS = [
  'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',
  'M14 14.8V4.5a2 2 0 0 0-4 0v10.3a4 4 0 1 0 4 0z',
  'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
  'M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0M15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0M12 3v6',
  'M21 5h-7M10 5H3M21 12h-9M8 12H3M21 19h-5M12 19H3M14 3v4M8 10v4M16 17v4',
  'M15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2'
]
const WORDS: Record<ScreenState['status'], [number, string]> = {
  printing: [0, 'Printing'], paused: [0, 'Paused'], heating: [1, 'Heating'], cooling: [1, 'Cooling'], unknown: [1, 'Unknown'], homing: [2, 'Homing'], probing: [2, 'Probing'], updating: [5, 'Updating'], idle: [1, 'Ready']
}

/** What is being printed, for the picture of it: its lines (six numbers each) and how many are laid; its colour. */
export interface FacePrint { lines: Float32Array, count: number, done: number, ink: string }

/** "1H 05M LEFT", as the panel has it. */
export function leftWords (seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return ''
  const m = Math.round(seconds / 60)
  return m >= 60 ? `${Math.floor(m / 60)}H ${String(m % 60).padStart(2, '0')}M LEFT` : `${m}M LEFT`
}

/** What the face depends on: it is painted again only when this changes. */
const degrees = (t: number | null) => t === null ? '–' : `${Math.round(t)}°`
export const faceKey = (s: ScreenState | null) => s ? [s.status, s.heatLabel, s.progress, degrees(s.nozzleTemp), s.nozzleTarget, degrees(s.bedTemp), s.connected, s.step, leftWords(s.left), s.layer, prints(s) && s.jobName, s.colour].join() : ''
const prints = (s: ScreenState) => s.status === 'printing' || s.status === 'paused'

/** The panel's own light theme (MuonUI, src/panel/theme.ts). The screen is always light, whatever the page is. */
export const PANEL = {
  bg: '#ffffff', base: '#e9eded', ink: '#0f1719', mute: '#6a7679', faint: 'rgba(15,23,25,.07)', cur: '#0f1719', curInk: '#ffffff', teal: '#1e7f79', amber: '#c93400', green: '#008932', red: '#d70015'
}

type Paper = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
/** The panel's own icons for a print, and its places for them: 25 degrees apart, from half past three on. */
const PRINT_ICONS = [
  'M6.2 12a1.2 1.2 0 1 1-2.4 0a1.2 1.2 0 0 1 2.4 0M13.2 12a1.2 1.2 0 1 1-2.4 0a1.2 1.2 0 0 1 2.4 0M20.2 12a1.2 1.2 0 1 1-2.4 0a1.2 1.2 0 0 1 2.4 0',
  'M6 5h4v14H6zM14 5h4v14h-4z',
  'M21 5h-7M10 5H3M21 12h-9M8 12H3M21 19h-5M12 19H3M14 3v4M8 10v4M16 17v4',
  'M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0M15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0M12 3v6',
  'M6 6h12v12H6z'
]
const PLAY = 'M7 4v16l13-8z'
const MONO = 'ui-monospace, Menlo, Consolas, monospace'
/** The panel is 480 across and counts its angles from the top. */
const turn = (deg: number) => (deg - 90) * Math.PI / 180

function words (c: Paper, text: string, y: number, size: number, ink: string, wide: number, face = MONO) {
  c.fillStyle = ink
  c.font = `${size}px ${face}`
  let shown = text
  while (shown.length > 4 && c.measureText(shown).width > wide) shown = shown.slice(0, -2)
  c.fillText(shown === text ? text : `${shown.trim()}…`, 0, y - 240 + size * 0.36)
}

/** While it prints, or gets ready to: the panel's Printing and Start screens. */
function paintPrint (c: Paper, s: ScreenState, print: FacePrint | null) {
  c.scale(512 / 480, 512 / 480)
  const paused = s.status === 'paused'
  const ink = paused ? PANEL.amber : PANEL.teal
  const arc = (r: number, from: number, to: number, wide: number, ink: string) => {
    c.lineWidth = wide
    c.strokeStyle = ink
    c.beginPath()
    c.arc(0, 0, r, turn(from), turn(to))
    c.stroke()
  }
  if (s.step !== null) {
    const wide = 300 / START_STEPS.length
    START_STEPS.forEach((_, i) => arc(218, -150 + i * wide + 2, -150 + (i + 1) * wide - 2, 6, i < s.step! ? PANEL.teal : PANEL.faint))
    words(c, s.jobName.toUpperCase(), 84, 11, PANEL.mute, 270)
    if (print) paintModel(c, print, 0, -40, 170, 130)
    words(c, START_STEPS[s.step], 330, 20, PANEL.ink, 300, '-apple-system, system-ui, sans-serif')
    words(c, `Step ${s.step + 1} of ${START_STEPS.length}`, 356, 13, PANEL.mute, 300)
    return
  }
  const part = Math.min(1, s.progress / 100)
  arc(222, -110, 110, 6, PANEL.faint)
  if (part > 0) arc(222, -110, -110 + 220 * part, 6, ink)
  const [ex, ey] = [Math.cos(turn(-110 + 220 * part)) * 222, Math.sin(turn(-110 + 220 * part)) * 222]
  c.fillStyle = PANEL.bg
  c.beginPath()
  c.arc(ex, ey, 5, 0, 7)
  c.fill()
  c.lineWidth = 2
  c.strokeStyle = ink
  c.stroke()
  // Menu, Pause or Resume, Tune, Filament, Cancel, and the stop. Where the knob stands isn't told, so none is marked.
  for (let i = 0; i < 6; i++) {
    const a = turn(117.5 + i * 25)
    c.save()
    c.translate(Math.cos(a) * 180, Math.sin(a) * 180)
    c.fillStyle = i === 5 ? PANEL.red : PANEL.base
    c.beginPath()
    c.arc(0, 0, 23, 0, 7)
    c.fill()
    c.lineWidth = i === 5 ? 3.4 : 2
    c.strokeStyle = i === 5 ? PANEL.curInk : PANEL.ink
    c.scale(20 / 24, 20 / 24)
    c.translate(-12, -12)
    c.stroke(new Path2D(i === 5 ? 'M12 4v10M12 19.4v.2' : i === 1 && paused ? PLAY : PRINT_ICONS[i]))
    c.restore()
  }
  words(c, s.jobName.toUpperCase(), 62, 11, PANEL.mute, 300)
  if (print) paintModel(c, print, 0, 168 - 240, 150, 120)
  words(c, `${s.progress}%`, 262, 30, paused ? PANEL.amber : PANEL.ink, 200, '-apple-system, system-ui, sans-serif')
  const layer = s.layer ? `LAYER ${s.layer[0]}${s.layer[1] ? `/${s.layer[1]}` : ''}` : ''
  words(c, paused ? 'PAUSED · PARKED' : [leftWords(s.left), layer].filter(Boolean).join(' · '), 293, 11, paused ? PANEL.amber : PANEL.mute, 300)
}

/** Of so many lines at most is the small picture made. */
const MOST_LINES = 3000
/** The part, from its own lines, seen a little from above: what is laid in its colour, the rest faint. */
function paintModel (c: Paper, { lines, count, done, ink }: FacePrint, x: number, y: number, wide: number, high: number) {
  if (!count) return
  const skip = Math.max(1, Math.ceil(count / MOST_LINES))
  const place = (o: number): [number, number] => {
    const [a, b] = [lines[o] - 100, lines[o + 1] - 90]
    return [a * 0.82 - b * 0.57, (a * 0.57 + b * 0.82) * 0.42 - lines[o + 2] * 0.9]
  }
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < count; i += skip) {
    const [px, py] = place(i * 6)
    ;[x0, y0, x1, y1] = [Math.min(x0, px), Math.min(y0, py), Math.max(x1, px), Math.max(y1, py)]
  }
  const k = Math.min(wide / Math.max(1, x1 - x0), high / Math.max(1, y1 - y0))
  const draw = (from: number, to: number, colour: string) => {
    c.strokeStyle = colour
    c.lineWidth = 1.6
    c.beginPath()
    for (let n = 0; from + n * skip < to; n++) {
      // Not every so-manieth: in a file of even rings that would be the same places of each.
      const i = Math.min(to - 1, from + Math.floor((n + (n * 0.618) % 1) * skip))
      const [a, b] = [place(i * 6), place(i * 6 + 3)]
      c.moveTo(x + (a[0] - (x0 + x1) / 2) * k, y + (a[1] - (y0 + y1) / 2) * k)
      c.lineTo(x + (b[0] - (x0 + x1) / 2) * k, y + (b[1] - (y0 + y1) / 2) * k)
    }
    c.stroke()
  }
  if (done < count) draw(done, count, PANEL.faint)
  if (done > 0) draw(0, done, ink)
}

export function paintFace (c: Paper, s: ScreenState | null, printing: FacePrint | null = null) {
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.fillStyle = PANEL.bg
  c.fillRect(0, 0, 512, 512)
  // Nothing known, or nobody there to say it: light, and empty.
  if (!s?.connected) return
  c.translate(256, 256)
  c.lineCap = c.lineJoin = 'round'
  c.textAlign = 'center'
  if (prints(s)) return paintPrint(c, s, printing)
  const [on, word] = WORDS[s.status] ?? WORDS.idle
  const arc = (r: number, from: number, to: number, wide: number, ink: string) => {
    c.lineWidth = wide
    c.strokeStyle = ink
    c.beginPath()
    c.arc(0, 0, r, from, to)
    c.stroke()
  }
  ICONS.forEach((icon, i) => {
    const a = Math.PI + (i * Math.PI) / 3
    c.save()
    c.translate(Math.cos(a) * 171, Math.sin(a) * 171)
    c.fillStyle = i === on ? PANEL.cur : PANEL.base
    c.beginPath()
    c.arc(0, 0, 41, 0, 7)
    c.fill()
    const part = i === 1 && s.nozzleTarget > 0 && s.nozzleTemp !== null ? Math.min(1, s.nozzleTemp / s.nozzleTarget) : 0
    if (part > 0) arc(50, -Math.PI / 2, -Math.PI / 2 + part * Math.PI * 2, 6, Math.abs(s.nozzleTemp! - s.nozzleTarget) < 2 ? PANEL.green : PANEL.amber)
    c.lineWidth = 2.2
    c.strokeStyle = i === on ? PANEL.curInk : PANEL.ink
    c.scale(1.35, 1.35)
    c.translate(-12, -12)
    c.stroke(new Path2D(icon))
    c.restore()
  })
  c.fillStyle = PANEL.ink
  c.font = '600 42px -apple-system, system-ui, sans-serif'
  c.fillText(s.heatLabel || word, 0, 4, 230)
  c.fillStyle = PANEL.mute
  c.font = '500 24px -apple-system, system-ui, sans-serif'
  c.fillText(`${degrees(s.nozzleTemp)} / ${degrees(s.bedTemp)}`, 0, 50)
}
