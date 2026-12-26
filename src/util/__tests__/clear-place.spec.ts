import { describe, expect, it } from 'vitest'
import { clearPlace } from '../clear-place'

const wide = { left: 12, right: 363 }
const row = (top: number, bottom: number) => ({ top, bottom, ...wide })
const notice = row(72, 197)

describe('a place that covers nothing which must stay in reach (KAN-13866)', () => {
  const float = { height: 87, ...wide }

  it('at the bottom while that is free, as a toast always was', () => {
    expect(clearPlace(float, { top: 56, bottom: 779 }, [notice])).toBe(779 - 8 - 87)
  })

  it('under the stop\'s notice where the job\'s buttons are at the bottom', () => {
    expect(clearPlace(float, { top: 56, bottom: 779 }, [notice, row(713, 757)])).toBe(205)
  })

  it('under the header where nothing is, and in between where both ends are taken', () => {
    expect(clearPlace(float, { top: 56, bottom: 602 }, [row(540, 590)])).toBe(64)
    expect(clearPlace(float, { top: 56, bottom: 602 }, [notice, row(290, 330), row(540, 590)])).toBe(338)
  })

  it('what is beside it does not count', () => {
    expect(clearPlace(float, { top: 56, bottom: 602 }, [{ top: 540, bottom: 590, left: 400, right: 500 }])).toBe(507)
  })

  it('no place: none is named, whatever the page scrolls to', () => {
    expect(clearPlace(float, { top: 56, bottom: 300 }, [notice, row(240, 284)])).toBeNull()
    for (let top = -60; top < 500; top++) {
      const buttons = row(top, top + 44)
      const at = clearPlace(float, { top: 56, bottom: 485 }, [notice, buttons])
      expect(at).not.toBeNull()
      for (const k of [notice, buttons]) expect(at! + 87 <= k.top || at! >= k.bottom).toBe(true)
    }
  })
})
