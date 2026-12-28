import { faceKey, paintFace, PANEL } from '../face'
import { screenFrom, type ScreenState } from '../../live-state'

/** A sheet that keeps what is put on it, in order: with what colour, and what words. */
function sheet () {
  const fills: string[] = []
  const words: string[] = []
  const lines: string[] = []
  const inks = new Set<string>()
  const c = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: '',
    lineCap: '',
    lineJoin: '',
    fillRect: () => { fills.push(c.fillStyle) },
    fill: () => { fills.push(c.fillStyle) },
    stroke: () => { inks.add(c.strokeStyle) },
    fillText: (t: string) => { words.push(t); inks.add(c.fillStyle) },
    setTransform () {},
    translate () {},
    scale () {},
    save () {},
    restore () {},
    beginPath () {},
    arc () {},
    moveTo () {},
    lineTo: () => { lines.push(c.strokeStyle) },
    measureText: (t: string) => ({ width: t.length * 6 })
  }
  return { c: c as unknown as CanvasRenderingContext2D, fills, words, inks, lines }
}
const said: ScreenState = { status: 'printing', progress: 41, nozzleTemp: 220, nozzleTarget: 220, bedTemp: 60, bedTarget: 60, jobName: 'a.gcode', connected: true, step: null, left: 3900, layer: [27, 63], colour: '#0f9a8e' }
/** How light a colour is, 0 to 1. */
const light = (hex: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0) / 765

describe('the round screen', () => {
  beforeEach(() => { vi.stubGlobal('Path2D', class {}) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('is light, with dark words and icons on it, whatever it says', () => {
    for (const status of ['heating', 'homing', 'probing', 'updating', 'idle'] as const) {
      const { c, fills, words, inks } = sheet()
      paintFace(c, { ...said, status })
      expect(light(fills[0])).toBe(1)
      expect(words).toHaveLength(2)
      expect(inks.has(PANEL.ink)).toBe(true)
      // Only the one the knob stands on is dark, as on the panel.
      expect(fills.slice(1).filter(f => light(f) < 0.5)).toEqual([PANEL.cur])
    }
  })

  it('is light and empty while nobody says anything: no picture, no number', () => {
    for (const s of [null, { ...said, connected: false }]) {
      const { c, fills, words, inks } = sheet()
      paintFace(c, s)
      expect(fills).toEqual([PANEL.bg])
      expect(words).toEqual([])
      expect(inks.size).toBe(0)
    }
  })

  it('has the ring round the heat orange on the way and green once it is there, as on the panel', () => {
    const inks = (nozzleTemp: number) => {
      const s = sheet()
      paintFace(s.c, { ...said, status: 'heating', nozzleTemp })
      return s.inks
    }
    expect([inks(120).has(PANEL.amber), inks(120).has(PANEL.green)]).toEqual([true, false])
    expect([inks(219).has(PANEL.amber), inks(219).has(PANEL.green)]).toEqual([false, true])
  })

  it('never shows a temperature nobody reported', () => {
    const { c, words } = sheet()
    paintFace(c, { ...said, status: 'idle', nozzleTemp: null, bedTemp: 24 })
    expect(words).toEqual(['Ready', '– / 24°'])
    expect(faceKey({ ...said, nozzleTemp: null })).not.toBe(faceKey({ ...said, nozzleTemp: 0 }))
  })

  it('prints: what the panel shows then, percent, time and layer, and the stop in red', () => {
    const { c, fills, words } = sheet()
    paintFace(c, said)
    expect(light(fills[0])).toBe(1)
    expect(words).toEqual(['A.GCODE', '41%', '1H 05M LEFT · LAYER 27/63'])
    expect(fills.filter(f => f === PANEL.red)).toHaveLength(1)
    const paused = sheet()
    paintFace(paused.c, { ...said, status: 'paused' })
    expect(paused.words).toEqual(['A.GCODE', '41%', 'PAUSED · PARKED'])
    // Nothing is said about what isn't known.
    const bare = sheet()
    paintFace(bare.c, { ...said, left: null, layer: null })
    expect(bare.words).toEqual(['A.GCODE', '41%', ''])
  })

  it('gets ready to print: the step it is at, as the panel counts them', () => {
    const { c, words } = sheet()
    paintFace(c, { ...said, step: 3, progress: 0 })
    expect(words).toEqual(['A.GCODE', 'Tuning resonance', 'Step 4 of 8'])
    const facts = { printState: 'printing', updating: false, homing: false, probing: false, progress: 0, nozzle: null, bed: null, filename: 'a.gcode', connected: true }
    expect(['start', 'home_z', 'bed_wait', 'hotend_wait_target', '', 'something new'].map(phase => screenFrom({ ...facts, phase }).step)).toEqual([0, 3, 5, 7, null, null])
  })

  it('has the part itself, as far as it is laid', () => {
    const { c, lines } = sheet()
    paintFace(c, said, { lines: new Float32Array(60 * 6).map((_, i) => i % 7), count: 60, done: 20, ink: '#123456' })
    expect(lines.filter(l => l === '#123456')).toHaveLength(20)
    expect(lines.filter(l => l === PANEL.faint)).toHaveLength(40)
  })

  it('reckons the time left as the panel does: by its own pace, before that by the file', () => {
    const facts = { printState: 'printing', updating: false, homing: false, probing: false, nozzle: null, bed: null, filename: '', connected: true, reckoned: 1000 }
    expect(screenFrom({ ...facts, progress: 0.5, printed: 600 }).left).toBe(600)
    expect(screenFrom({ ...facts, progress: 0.02, printed: 90 }).left).toBe(980)
    expect(screenFrom({ ...facts, progress: 0.02, reckoned: null }).left).toBeNull()
  })
})
