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

describe('KAN-15082 no stop in the top bar of a loading page', () => {
  const loading = { ...open, loading: true }

  it('nothing on a loading page, neither the octagon nor the menu', () => {
    expect(headerStopMode(PAGE, loading)).toBe('none')
    expect(headerStopMode(PAGE, { ...none, loading: true })).toBe('none')
    expect(headerStopMode({ path: '/library', params: {} }, loading)).toBe('none')
  })

  it('as before while a stop is on its way or its outcome is still said', () => {
    expect(headerStopMode(PAGE, { ...loading, stopping: true })).toBe('octagon')
    expect(headerStopMode(ACCOUNT, { ...loading, stopping: true })).toBe('menu')
    expect(headerStopMode(ALL, { ...loading, stopping: true })).toBe('none')
    expect(headerStopMode(PAGE, { ...loading, stopping: true, foreign: true })).toBe('none')
  })

  it('as before off a loading page, whether or not a stop is under way', () => {
    for (const stopping of [false, true]) {
      expect(headerStopMode(PAGE, { ...open, loading: false, stopping })).toBe('octagon')
      expect(headerStopMode(ACCOUNT, { ...open, loading: false, stopping })).toBe('menu')
      expect(headerStopMode(ALL, { ...open, loading: false, stopping })).toBe('none')
    }
  })
})
