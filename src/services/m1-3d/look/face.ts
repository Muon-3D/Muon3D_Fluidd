// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
import type { ScreenState } from '../live-state'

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
  printing: [0, 'Printing'], paused: [0, 'Paused'], heating: [1, 'Heating'], homing: [2, 'Homing'], probing: [2, 'Probing'], updating: [5, 'Updating'], idle: [1, 'Ready']
}

/** What the face depends on: it is painted again only when this changes. */
const degrees = (t: number | null) => t === null ? '–' : `${Math.round(t)}°`
export const faceKey = (s: ScreenState | null) => s ? [s.status, s.progress, degrees(s.nozzleTemp), s.nozzleTarget, degrees(s.bedTemp), s.connected].join('|') : ''

/** The panel's own light theme (MuonUI, src/panel/theme.ts). The screen is always light, whatever the page is. */
export const PANEL = {
  bg: '#ffffff', base: '#e9eded', ink: '#0f1719', mute: '#6a7679', faint: 'rgba(15,23,25,.07)', cur: '#0f1719', curInk: '#ffffff', teal: '#1e7f79', amber: '#c93400', green: '#008932'
}

export function paintFace (c: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, s: ScreenState | null) {
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.fillStyle = PANEL.bg
  c.fillRect(0, 0, 512, 512)
  // Nothing known, or nobody there to say it: light, and empty.
  if (!s?.connected) return
  c.translate(256, 256)
  c.lineCap = c.lineJoin = 'round'
  const [on, word] = WORDS[s.status] ?? WORDS.idle
  const print = s.status === 'printing' || s.status === 'paused'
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
    const part = i === 0 && print ? s.progress / 100 : i === 1 && s.nozzleTarget > 0 && s.nozzleTemp !== null ? Math.min(1, s.nozzleTemp / s.nozzleTarget) : 0
    if (part > 0) arc(50, -Math.PI / 2, -Math.PI / 2 + part * Math.PI * 2, 6, i === 0 ? PANEL.teal : Math.abs(s.nozzleTemp! - s.nozzleTarget) < 2 ? PANEL.green : PANEL.amber)
    c.lineWidth = 2.2
    c.strokeStyle = i === on ? PANEL.curInk : PANEL.ink
    c.scale(1.35, 1.35)
    c.translate(-12, -12)
    c.stroke(new Path2D(icon))
    c.restore()
  })
  // How far the print is, along the foot of the rim, as on the panel.
  if (print) {
    const [from, to] = [Math.PI * 2 / 3, Math.PI / 3]
    arc(249, to, from, 5, PANEL.faint)
    if (s.progress > 0) arc(249, from - (from - to) * Math.min(1, s.progress / 100), from, 5, PANEL.teal)
  }
  c.textAlign = 'center'
  c.fillStyle = PANEL.ink
  c.font = `600 ${print ? 74 : 42}px -apple-system, system-ui, sans-serif`
  c.fillText(print ? `${s.progress}%` : word, 0, print ? 14 : 4)
  c.fillStyle = PANEL.mute
  c.font = '500 24px -apple-system, system-ui, sans-serif'
  c.fillText(print ? word : `${degrees(s.nozzleTemp)} / ${degrees(s.bedTemp)}`, 0, 50)
}
