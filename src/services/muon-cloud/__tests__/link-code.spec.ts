import { describe, expect, it } from 'vitest'
import { codeExpiryLine, codeSecondsLeft, formatCountdown, groupLinkCode, normalizeLinkCode } from '../link-code'

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)

describe('the code as the printer shows it (I-882)', () => {
  it('accepts it with or without the space, dashes or other marks', () => {
    for (const typed of ['482 291', '482291', '482-291', ' 482 291 ', '482 291', '482.291']) {
      expect(normalizeLinkCode(typed)).toBe('482291')
    }
  })
  it('keeps six digits, drops letters', () => {
    expect(normalizeLinkCode('4822919')).toBe('482291')
    expect(normalizeLinkCode('ab4c82x291')).toBe('482291')
    expect(normalizeLinkCode('')).toBe('')
  })
  it('groups it in threes like the panel', () => {
    expect(groupLinkCode('482291')).toBe('482 291')
    expect(groupLinkCode('482')).toBe('482')
    expect(groupLinkCode('4822')).toBe('482 2')
  })
})

describe('the code countdown', () => {
  it('counts down from the printer expiry in Unix seconds', () => {
    expect(codeSecondsLeft(NOW / 1000 + 299, NOW)).toBe(299)
    expect(codeSecondsLeft(NOW / 1000 + 298.4, NOW + 1000)).toBe(297)
  })
  it('stops at zero once it expired', () => {
    expect(codeSecondsLeft(NOW / 1000 - 5, NOW)).toBe(0)
  })
  it('shows nothing when there is no expiry or the clock is not set', () => {
    expect(codeSecondsLeft(null, NOW)).toBeNull()
    expect(codeSecondsLeft(undefined, NOW)).toBeNull()
    expect(codeSecondsLeft('soon', NOW)).toBeNull()
    expect(codeSecondsLeft(NOW / 1000 + 300, Date.UTC(1970, 0, 1))).toBeNull()
  })
  it('formats minutes and seconds', () => {
    expect(formatCountdown(299)).toBe('4:59')
    expect(formatCountdown(5)).toBe('0:05')
  })
  it('says it expired and where the new code is, never a fake timer', () => {
    expect(codeExpiryLine(299)).toBe('The code on the printer expires in 4:59.')
    expect(codeExpiryLine(0)).toBe('The code expired. Read the new code on the printer.')
    expect(codeExpiryLine(null)).toBeNull()
  })
})
