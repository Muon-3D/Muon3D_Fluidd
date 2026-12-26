import { describe, expect, it } from 'vitest'
import { headerStopMode } from '../header-stop-mode'

const PAGE = { path: '/hazel/control', params: { printer: 'hazel' }, meta: { frame: 'printer' } }
const ACCOUNT = { path: '/account', params: {}, meta: { printerIndependent: true } }
const ALL = { path: '/', params: {} }
const open = { open: true, foreign: false }
const none = { open: false, foreign: false }

describe('KAN-13215 which stop the top bar has', () => {
  it('the octagon on a printer\'s own page, also before anything says it is open', () => {
    expect(headerStopMode(PAGE, open)).toBe('octagon')
    expect(headerStopMode(PAGE, none)).toBe('octagon')
    expect(headerStopMode({ path: '/hazel', params: { printer: 'hazel' } }, open)).toBe('octagon')
  })

  it('the menu\'s named entry on any other page with a printer open behind, and nothing without one', () => {
    expect(headerStopMode(ACCOUNT, open)).toBe('menu')
    expect(headerStopMode({ path: '/library', params: {} }, open)).toBe('menu')
    expect(headerStopMode(ACCOUNT, none)).toBe('none')
  })

  it('nothing on All printers, whose cards have their own, nor in another printer\'s section', () => {
    expect(headerStopMode(ALL, open)).toBe('none')
    expect(headerStopMode(PAGE, { open: true, foreign: true })).toBe('none')
  })
})
