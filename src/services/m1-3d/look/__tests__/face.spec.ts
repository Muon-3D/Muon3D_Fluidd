import { faceKey, paintFace, PANEL } from '../face'
import type { ScreenState } from '../../live-state'

/** A sheet that keeps what is put on it, in order: with what colour, and what words. */
function sheet () {
  const fills: string[] = []
  const words: string[] = []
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
    arc () {}
  }
  return { c: c as unknown as CanvasRenderingContext2D, fills, words, inks }
}
const said: ScreenState = { status: 'printing', progress: 41, nozzleTemp: 220, nozzleTarget: 220, bedTemp: 60, bedTarget: 60, jobName: 'a.gcode', connected: true }
/** How light a colour is, 0 to 1. */
const light = (hex: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0) / 765

describe('the round screen', () => {
  beforeEach(() => { vi.stubGlobal('Path2D', class {}) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('is light, with dark words and icons on it, whatever it says', () => {
    for (const status of ['printing', 'paused', 'heating', 'homing', 'probing', 'updating', 'idle'] as const) {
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
})
