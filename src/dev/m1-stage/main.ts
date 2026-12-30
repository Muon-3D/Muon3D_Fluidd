import { purgeReports } from './purge-reports'
import { LiveSync } from '@/services/m1-3d/live-sync'
import { createLookViewer } from '@/services/m1-3d/look/look-viewer'
import { loadModel } from '@/services/m1-3d/look/model'
import { stillHeight, stillPicture } from '@/services/m1-3d/look/still'
import { modelSettings } from '@/services/m1-3d/device-settings'
import type { DrawnState } from '@/services/m1-3d/m1-viewer'
import { NO_COLOUR, type Toolpath } from '@/services/m1-3d/toolpath'
import { motionPathFrom } from '@/services/m1-3d/motion'
import type { MachineState } from '@/services/m1-3d/look/clips/state'
import { axesAt, EXAMPLES, exampleOf, FITTED, lastOf, M1_ENDS, stateAt, type Example } from '@/services/m1-3d/look/clips/examples'
import { lookAt } from '@/services/m1-3d/look/clips/status-lights'

/**
 * The live printer in every state it can be in, without a printer. Run the page (npm run dev) and open
 * /src/dev/m1-stage/index.html. In the address:
 *   ?play=plate    this state (clips/examples.ts), again and again; loop=0 once
 *   ?theme=light   by day; ?reduced=1 as for a person who asked for less motion; ?bare=1 the picture alone
 *   ?m1soft=1      as on a computer without a graphics chip
 *   ?still=idle    the machine as the page's still picture shows it, or still=printing from lower down, or still=part with a
 *                  print hanging there (tools/m1-stage-stills.mjs); &m1cut=0 without its studio, before black, 1 before white
 * window.m1Stage is there for tests: play(name), set({ plate: 'off' }), and what was drawn last.
 */
const query = new URLSearchParams(location.search)
const form = document.querySelector('form')!
const out = document.querySelector('output')!
const canvas = document.querySelector('canvas')!
document.body.classList.toggle('day', query.get('theme') === 'light')
document.body.classList.toggle('bare', query.get('bare') === '1')

/** A round, fluted shade: 0.3 mm layers, one wall. */
function print (): Toolpath {
  const [layers, points] = [200, 150]
  const positions = new Float32Array(layers * points * 6)
  const ends = new Float64Array(layers * points)
  let n = 0
  for (let j = 0; j < layers; j++) {
    const at = (i: number) => {
      const a = (i / points) * Math.PI * 2
      const r = 42 + 9 * Math.cos(8 * a) * Math.exp(-2.4 * (j / layers) ** 2) + 5 * (j / layers)
      return [100 + r * Math.cos(a), 90 + r * Math.sin(a)]
    }
    for (let i = 0; i < points; i++) {
      const z = (j + 1) * 0.3
      positions.set([...at(i), z, ...at(i + 1), z], n * 6)
      ends[n] = ++n
    }
  }
  return { positions, ends, count: n }
}

/** Four things of one print that would only have met higher up: a round foot, two posts and a flat block. */
function parts (): Toolpath {
  const at: number[] = []
  const round = (x: number, y: number, r: number, corners: number, z: number, turn = 0) => {
    for (let i = 0; i < corners; i++) {
      const [a, b] = [i, i + 1].map(k => (k / corners) * Math.PI * 2 + turn)
      at.push(x + r * Math.cos(a), y + r * Math.sin(a), z, x + r * Math.cos(b), y + r * Math.sin(b), z)
    }
  }
  for (let z = 0.3; z <= 54; z += 0.3) {
    if (z <= 18) for (let r = 2; r <= 20; r += z < 1.3 || z > 17 ? 0.5 : 18) round(64, 104, r, 40, z)
    if (z <= 54) for (const x of [104, 140]) round(x, 74, 6, 24, z)
    if (z <= 10) for (let r = 2; r <= 22; r += z < 1.3 || z > 9 ? 0.5 : 20) round(126, 118, r, 4, z, Math.PI / 4)
  }
  const positions = new Float32Array(at)
  const count = positions.length / 6
  return { positions, ends: Float64Array.from({ length: count }, (_, i) => i + 1), count }
}

// For this page only: nothing of it is kept.
if (query.get('reduced') === '1') modelSettings.animations = false
const sync = new LiveSync()
const viewer = createLookViewer(canvas, loadModel())
const path = print()
/** The same lines as the moves of a file, one a line, at this many millimetres a second. */
const SPEED = 80
const motion = motionPathFrom(Array.from({ length: path.count }, (_, i) => {
  const [x, y, z] = path.positions.subarray(i * 6 + 3, i * 6 + 6)
  return { x, y, z, e: 1, f: SPEED * 60, filePosition: i + 1 }
}))
let reportedAt = -Infinity
let purgeUsed = 0
let nextReport = 0
/** What a printer at work reports four times a second: where it is on its file, and how fast. */
function follow (from: number, ms: number, now: number) {
  if (now - reportedAt < 250) return
  reportedAt = now
  const start = Math.max(1, Math.round(from * path.count))
  const at = motion.t[start] + ms / 1000
  let i = start
  while (i < motion.count - 1 && motion.t[i] < at) i++
  const k = 1 - Math.min(1, (motion.t[i] - at) / Math.max(1e-6, motion.t[i] - motion.t[i - 1]))
  const place = [motion.x, motion.y, motion.z].map(a => a[i - 1] + (a[i] - a[i - 1]) * k) as [number, number, number]
  axesNow = { x: place[0], y: place[1], z: place[2] }
  // Five millimetres of filament a second.
  sync.setUsed(purgeUsed + ms / 200)
  sync.observe({ at: now, live: place, velocity: SPEED, extruderVelocity: 3, target: [motion.x[i + 4], motion.y[i + 4], motion.z[i + 4]], speedFactor: 1, filePosition: i + 60 })
}
let axesNow = { x: 100, y: 90, z: 40 }
let drawn: DrawnState | null = null
let frames = 0
let machine: MachineState = { ...FITTED }
let story: { example: Example, from: number, reports: ReturnType<typeof purgeReports> } | null = null
/** Which of the printer's status lights a story shows now, by name. */
let lit = ''
const lessMotion = () => !modelSettings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches
const loops = query.get('loop') !== '0'

function tell (next: MachineState, axes: { x: number, y: number, z: number }) {
  machine = next
  const { homed } = next
  sync.setPose({ x: homed.x ? axes.x : null, y: homed.y ? axes.y : null, z: homed.z ? axes.z : null, led: false, progress: 0 })
  // As the page does from the printer's settings and reports: the M1's own ends, and the axis that is looking for its.
  const home = next.homing !== 'none' && next.homing !== 'unknown' ? next.homing : null
  sync.setHoming(home ? ['x', 'y', 'z'] : [], M1_ENDS, performance.now())
  if (home) sync.homing.seeks(home, performance.now())
  sync.setMachine(next, performance.now())
  const heat = (h: MachineState['nozzle']) => h === 'unknown' ? { now: null, target: 0 } : h
  const [nozzle, bed] = [heat(next.nozzle), heat(next.bed)]
  viewer.setScreen({
    status: next.activity === 'printing' || next.activity === 'paused' ? next.activity : next.homing !== 'none' && next.homing !== 'unknown' ? 'homing' : next.touch || (next.mesh && !next.mesh.over) ? 'probing' : next.activity === 'updating' ? 'updating' : nozzle.now !== null && nozzle.target > nozzle.now + 2 ? 'heating' : 'idle',
    progress: Math.round((story?.example.printed ?? 0.4) * 100),
    nozzleTemp: nozzle.now,
    nozzleTarget: nozzle.target,
    bedTemp: bed.now,
    bedTarget: bed.target,
    jobName: 'lamp_shade',
    connected: next.heard && next.activity !== 'offline',
    step: null,
    left: 3900,
    layer: [27, 63],
    colour: '#0f9a8e'
  })
  viewer.setLeds(next.leds.left, next.leds.right)
  viewer.wake()
}

function play (name: string) {
  const example = exampleOf(name)
  if (!example) throw new Error(`no such state: ${name}; there are ${EXAMPLES.map(e => e.name).join(', ')}`)
  ;(form.elements.namedItem('play') as HTMLSelectElement).value = name
  sync.setPath(null)
  sync.setPath(example.prints ? motion : null)
  const hangs = example.apart ? parts() : path
  viewer.setPrint(example.printed !== undefined ? hangs : null, typeof FITTED.colour === 'number' ? FITTED.colour : 0)
  sync.setFileDone(Math.round((example.printed ?? 0) * hangs.count))
  sync.clips.forget()
  sync.newPrint()
  sync.trace.clear()
  sync.unseen()
  reportedAt = -Infinity
  nextReport = purgeUsed = 0
  sync.setUsed(0)
  story = { example, from: performance.now(), reports: purgeReports(example) }
}

function tick () {
  if (story) {
    const at = performance.now() - story.from
    const { example } = story
    const ends = Math.max(1500, lastOf(example)) + 3000
    if (example.grows && sync.setFileDone(Math.round((example.printed! + example.grows * Math.min(1, at / 8000)) * path.count))) viewer.wake()
    const purging = !!example.purges && at < example.purges
    while (nextReport < story.reports.length && story.reports[nextReport].at <= at) {
      const { used, ...report } = story.reports[nextReport++]
      sync.setUsed(purgeUsed = used)
      sync.observe({ ...report, at: story.from + report.at })
    }
    if (!purging && example.prints) follow(example.printed!, at - (example.purges ?? 0), performance.now())
    lit = lookAt(example.lights ?? [], at) ?? ''
    tell(stateAt(example, at, !lessMotion()), example.prints && !purging ? axesNow : axesAt(example, at))
    if (at > ends && !example.prints) {
      if (loops) play(example.name)
      // Its status lights go on breathing; for somebody who wants less motion they stand still.
      else if (!example.lights || lessMotion()) story = null
    }
  }
  requestAnimationFrame(tick)
}

/** One state by hand, without a story: set({ plate: 'off' }). A printer that says something has been heard. */
function set (part: Partial<MachineState>) {
  story = null
  lit = ''
  tell({ ...machine, heard: true, ...part }, { x: 100, y: 90, z: 40 })
}

const select = form.elements.namedItem('play') as HTMLSelectElement
for (const e of EXAMPLES) select.add(new Option(e.title, e.name))
form.addEventListener('submit', e => {
  e.preventDefault()
  play(select.value)
})
select.addEventListener('change', () => play(select.value))
for (const [name, by] of [['back', -1], ['next', 1]] as const) {
  (form.elements.namedItem(name) as HTMLButtonElement).addEventListener('click', () => play(EXAMPLES[(select.selectedIndex + by + EXAMPLES.length) % EXAMPLES.length].name))
}
(form.elements.namedItem('day') as HTMLButtonElement).addEventListener('click', () => {
  document.body.classList.toggle('day')
  viewer.restyle()
})

viewer.follow(sync)
viewer.onDraw = state => {
  drawn = state
  frames++
  out.textContent = Object.entries(state.clips ?? {}).map(([k, v]) => `${k}: ${v.move ?? v.state}`).join('   ') + (lit && `   status lights: ${lit}`) + (sync.clips.words ? `   “${sync.clips.words}”` : '')
}
const stage = document.querySelector<HTMLElement>('.stage')!
const ready = new Promise<void>(resolve => {
  viewer.onFrame = () => {
    viewer.onFrame = null
    stage.classList.add('drawn')
    resolve()
  }
})
const still = query.get('still')
if (!still) {
  // Until then a still picture stands there, as on the Overview.
  const first = exampleOf(query.get('play') ?? 'plate')
  const img = stage.querySelector('img')!
  img.src = stillPicture(query.get('theme') !== 'light', !!first?.printed || !!first?.prints)
  img.style.height = stillHeight(!!first?.printed || !!first?.prints)
}
if (still) {
  // Nothing is claimed: no axis has a place, no filament a colour, and the screen is empty.
  const part = still === 'part'
  sync.clips.set({ ...FITTED, filament: 'unsensed', connector: 'unsensed', colour: 'unknown', homed: { x: false, y: false, z: false }, nozzle: 'unknown', bed: 'unknown' }, 0)
  // A print of no colour hangs there, for the pictures that say no more than "it is printing".
  viewer.setPrint(part ? path : null, NO_COLOUR)
  if (part) sync.setFileDone(path.count)
  viewer.setScreen({ status: still === 'printing' ? 'printing' : 'idle', progress: 0, nozzleTemp: 0, nozzleTarget: 0, bedTemp: 0, bedTarget: 0, jobName: '', connected: false, step: null, left: null, layer: null, colour: '' })
} else {
  tell(machine, { x: 100, y: 90, z: 40 })
  play(query.get('play') ?? 'plate')
}
tick()

declare global {
  interface Window {
    m1Stage: { ready: Promise<void>, play: (name: string) => void, set: (part: Partial<MachineState>) => void, names: string[], sync: LiveSync, viewer: typeof viewer, drawn: () => DrawnState | null, look: () => DrawnState['look'] | undefined, frames: () => number };
  }
}
window.m1Stage = { ready, play, set, names: EXAMPLES.map(e => e.name), sync, viewer, drawn: () => drawn, look: () => drawn?.look, frames: () => frames }
