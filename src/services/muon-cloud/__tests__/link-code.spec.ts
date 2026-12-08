import { describe, expect, it } from 'vitest'
import { codeDeadlineMs, codeExpiryLine, codeSecondsLeft, formatCountdown, groupLinkCode, normalizeLinkCode } from '../link-code'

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
  it('counts down from the time left, on this browser clock', () => {
    const deadline = codeDeadlineMs(NOW / 1000 + 299, NOW)
    expect(deadline).toBe(NOW + 299_000)
    expect(codeSecondsLeft(deadline, NOW)).toBe(299)
    expect(codeSecondsLeft(deadline, NOW + 1000)).toBe(298)
  })
  it('stops at zero once the deadline passed', () => {
    expect(codeSecondsLeft(NOW + 5000, NOW + 9000)).toBe(0)
  })
  it('shows no countdown when the printer clock is years behind', () => {
    expect(codeDeadlineMs(Date.UTC(2021, 0, 1) / 1000 + 300, NOW)).toBeNull()
  })
  it('shows no countdown when the printer clock is ahead', () => {
    expect(codeDeadlineMs(NOW / 1000 + 86400, NOW)).toBeNull()
    expect(codeDeadlineMs(NOW / 1000 + 601, NOW)).toBeNull()
  })
  it('accepts the full code lifetime', () => {
    expect(codeDeadlineMs(NOW / 1000 + 600, NOW)).toBe(NOW + 600_000)
  })
  it('shows nothing when there is no expiry', () => {
    expect(codeDeadlineMs(null, NOW)).toBeNull()
    expect(codeDeadlineMs(undefined, NOW)).toBeNull()
    expect(codeDeadlineMs('soon', NOW)).toBeNull()
    expect(codeSecondsLeft(null, NOW)).toBeNull()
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
