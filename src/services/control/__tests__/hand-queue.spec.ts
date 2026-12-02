import { afterEach, describe, expect, it, vi } from 'vitest'
import { HOLD_MS, clearHeld, clearNotice, handState, holdPress, isHandMoveScript, noteKlipperRefusal } from '../hand-queue'

afterEach(() => { clearHeld(); clearNotice(); vi.useRealTimers() })

describe('a held press (KAN-2606)', () => {
  it('goes once, when ready, and the latest press replaces the one waiting', () => {
    vi.useFakeTimers()
    let ready = false
    const first = vi.fn()
    const second = vi.fn()
    holdPress('a', first, () => ready)
    holdPress('a', second, () => ready)
    expect(handState.held).toBe(true)
    vi.advanceTimersByTime(500)
    expect(first).not.toHaveBeenCalled()
    ready = true
    vi.advanceTimersByTime(200)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(handState.held).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('is dropped after a few seconds, and says so', () => {
    vi.useFakeTimers()
    const run = vi.fn()
    holdPress('a', run, () => false)
    vi.advanceTimersByTime(HOLD_MS + 200)
    expect(run).not.toHaveBeenCalled()
    expect(handState.held).toBe(false)
    expect(handState.notice).toMatch(/waited too long/)
    expect(handState.noticeKind).toBe('dropped')
  })

  it('a new hold clears an old notice', () => {
    noteKlipperRefusal('Move out of range')
    holdPress('a', () => {}, () => false)
    expect(handState.notice).toBe('')
  })
})

describe("Klipper's refusal", () => {
  it('keeps its own words, with a wrapper taken off', () => {
    noteKlipperRefusal('Move out of range: 130.000 100.000 10.000 [0.000]')
    expect(handState.notice).toBe('Move out of range: 130.000 100.000 10.000 [0.000]')
    expect(handState.noticeKind).toBe('refused')
    noteKlipperRefusal("{'message': 'Must home axis first: 1.000 2.000 3.000 [0.000]'}")
    expect(handState.notice).toBe('Must home axis first: 1.000 2.000 3.000 [0.000]')
    noteKlipperRefusal('!! Move out of range')
    expect(handState.notice).toBe('Move out of range')
  })

  it('is about hand moves and homes only', () => {
    expect(isHandMoveScript('G28')).toBe(true)
    expect(isHandMoveScript('G28 Z')).toBe(true)
    expect(isHandMoveScript('SAVE_GCODE_STATE NAME=_ui_movement\nG91\nG1 X10 F7800\nRESTORE_GCODE_STATE NAME=_ui_movement')).toBe(true)
    expect(isHandMoveScript('SAVE_GCODE_STATE NAME=_ui_retract\nM83\nG1 E5 F300\nRESTORE_GCODE_STATE NAME=_ui_retract')).toBe(false)
    expect(isHandMoveScript('LED_MODE MODE=off')).toBe(false)
  })
})
