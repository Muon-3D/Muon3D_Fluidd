import type { Frame } from '../engine'
import { REEL_MS, SpoolRest } from '../spool-rest'

/** A frame of a print that has turned the spool so far, and loading by so much more. */
const frame = (reeled: number, loading = 0) => ({ reeling: true, reeled, look: { reel: reeled + loading } }) as unknown as Frame

describe('the turning spool on a slow computer', () => {
  it('goes on turning where drawing it is cheap, also after one slow picture', () => {
    const rest = new SpoolRest()
    for (const ms of [REEL_MS * 3, 0, 20, REEL_MS - 1, 30]) rest.took(ms, frame(1))
    expect(rest.of(frame(2))).toMatchObject({ reeling: true, look: { reel: 2 } })
  })

  it('stands still for good where it takes too long, at the place it had reached', () => {
    const rest = new SpoolRest()
    rest.took(REEL_MS + 1, frame(1))
    rest.took(REEL_MS + 1, frame(1.25))
    for (const reeled of [1.3, 4, 90]) expect(rest.of(frame(reeled))).toMatchObject({ reeling: false, look: { reel: 1.25 } })
  })

  it('still turns there while filament is loaded', () => {
    const rest = new SpoolRest()
    for (const at of [1, 1.2]) rest.took(200, frame(at))
    expect(rest.of(frame(5, 0.8)).look.reel).toBeCloseTo(2)
  })
})
