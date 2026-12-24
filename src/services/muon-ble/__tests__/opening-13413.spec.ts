/**
 * KAN-13413, round 3 of the big PC's second run, 24 Dec 2026: the secure connection stood, the page's first question went
 * out five times, not one packet came back, and after ten seconds the person stood at the list with "(lost) closed".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FELL_SILENT_MS, NO_WORD_MS, noteLinkUp, openingFailed, openUntilShown, ROUND_PAUSE_MS, ROUNDS, settled, START_OVER_WITHIN_MS, WentSilent, whileHeard } from '../opening'
import { bluetoothProgressText } from '../progress'

const ID = 'ab'.repeat(32)
let gone = () => {}
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { gone(); vi.useRealTimers() })

describe('KAN-13413: a question to a printer that has fallen silent', () => {
  it('is given up after 3 s when not one packet has come since', async () => {
    const before = Date.now()
    gone = noteLinkUp(ID, () => before)
    await vi.advanceTimersByTimeAsync(10)
    const asked = expect(whileHeard(ID, new Promise(() => {}))).rejects.toBeInstanceOf(WentSilent)
    await vi.advanceTimersByTimeAsync(NO_WORD_MS + 500)
    await asked
  })

  it('is waited for while the printer is still starting: it holds its answer, but it is heard', async () => {
    let heardAt = Date.now()
    gone = noteLinkUp(ID, () => heardAt)
    const alive = setInterval(() => { heardAt = Date.now() }, 5_000)
    setTimeout(() => { heardAt = Date.now() }, 200)
    let answer: (v: string) => void = () => {}
    const asked = whileHeard(ID, new Promise<string>(resolve => { answer = resolve }))
    await vi.advanceTimersByTimeAsync(25_000)
    answer('ready')
    expect(await asked).toBe('ready')
    clearInterval(alive)
  })

  it('is given up when the printer was heard and then is not any more', async () => {
    let heardAt = 0
    gone = noteLinkUp(ID, () => heardAt)
    const asked = expect(whileHeard(ID, new Promise(() => {}))).rejects.toBeInstanceOf(WentSilent)
    await vi.advanceTimersByTimeAsync(500)
    heardAt = Date.now()
    await vi.advanceTimersByTimeAsync(FELL_SILENT_MS + 500)
    await asked
  })
})

describe('KAN-13413: an opening goes on until the state is shown', () => {
  const run = (fail: unknown[], over = () => false) => {
    const log: string[] = []
    const said: Array<string | null> = []
    const done = openUntilShown({
      open: async () => { log.push('open'); said.push(bluetoothProgressText()); const e = fail.shift(); if (e) throw e },
      startOver: async () => { log.push('start over') },
      over
    }).then(() => 'opened', e => (e as Error).message)
    return { log, said, done }
  }

  it('a lost link and a silent printer start again from the radio, on the same press, and the page says that it goes on', async () => {
    const { log, said, done } = run([Object.assign(new Error('closed'), { kind: 'lost' }), new WentSilent()])
    await vi.advanceTimersByTimeAsync(2 * ROUND_PAUSE_MS)
    expect(await done).toBe('opened')
    expect(log).toEqual(['open', 'start over', 'open', 'start over', 'open'])
    expect(said).toEqual([null, 'Still connecting to the printer over Bluetooth (try 2)…', 'Still connecting to the printer over Bluetooth (try 3)…'])
    expect(bluetoothProgressText()).toBeNull()
  })

  it.each([
    ['the printer refused this browser', Object.assign(new Error('no'), { kind: 'refused' })],
    ['it is taken, or no radio link ever held', settled(new Error('Another device may be connected to it.'))],
    ['the person turned away', new Error('Cancelled')],
    ['something started on the printer that is open', Object.assign(new Error(''), { name: 'SwitchSuperseded' })]
  ])('not where that is the answer: %s', async (_what, error) => {
    const { log, done } = run([error])
    await done
    expect(log).toEqual(['open'])
  })

  it('one that fails at once does not spin: a breath between the goes, and six at most', async () => {
    const { log, done } = run(Array(100).fill(new WentSilent()))
    await vi.advanceTimersByTimeAsync(START_OVER_WITHIN_MS)
    expect(await done).toBe('The printer stopped answering over Bluetooth.')
    expect(log.filter(l => l === 'open')).toHaveLength(ROUNDS)
  })

  it('not once the person has gone elsewhere, nor after half a minute', async () => {
    expect((run([new WentSilent()], () => true)).log).toEqual(['open'])
    const log: string[] = []
    const late = openUntilShown({
      open: async () => { log.push('open'); await new Promise(resolve => setTimeout(resolve, START_OVER_WITHIN_MS + 1)); throw new WentSilent() },
      startOver: async () => {},
      over: () => false
    }).catch(e => (e as Error).message)
    await vi.advanceTimersByTimeAsync(START_OVER_WITHIN_MS + 10)
    await late
    expect(log).toEqual(['open'])
  })

  it("is told in words, never in the client's own", () => {
    expect(openingFailed(Object.assign(new Error('closed'), { kind: 'lost' }), 'Maple')).toBe('Maple stopped answering over Bluetooth while it was opening. Keep this device near it, then try again.')
    expect(openingFailed(settled(new Error('its own words')), 'Maple')).toBeNull()
  })
})
