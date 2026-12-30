import { afterEach, describe, expect, it } from 'vitest'
import { loadingPage, onLoadingPage, setLoadingPage } from '../loading-page'

const screen = {}

afterEach(() => {
  setLoadingPage(screen, false)
  loadingPage.pageStands = false
})

describe('KAN-15082 the loading page to the top bar', () => {
  it('KAN-15082: a loading screen that says so is a loading page', () => {
    setLoadingPage(screen, true)
    expect(onLoadingPage()).toBe(true)
  })

  it('KAN-15082: once the printer\'s page itself stands, a count left over takes nothing away', () => {
    setLoadingPage(screen, true)
    loadingPage.pageStands = true
    expect(onLoadingPage()).toBe(false)
  })

  it('KAN-15082: no screen says so: no loading page, whatever stands', () => {
    expect(onLoadingPage()).toBe(false)
    loadingPage.pageStands = true
    expect(onLoadingPage()).toBe(false)
  })
})
