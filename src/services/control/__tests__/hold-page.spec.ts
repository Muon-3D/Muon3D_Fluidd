import { afterEach, describe, expect, it } from 'vitest'
import { holdPage } from '../pin-menu'

// KAN-13215: the page is held while a menu with the stop is open, and let go whole.

describe('holding the page under an open menu', () => {
  const { style } = document.documentElement
  afterEach(() => { style.minHeight = style.overflowAnchor = '' })

  it('gives the page back as it was', () => {
    style.minHeight = '10px'
    const release = holdPage()
    expect(style.overflowAnchor).toBe('none')
    release()
    expect([style.minHeight, style.overflowAnchor]).toEqual(['10px', ''])
  })

  it.each([['the first menu closes first', [0, 1]], ['the second one does', [1, 0]]])('two menus at once: %s, held until both are closed', (_, order) => {
    const release = [holdPage(), holdPage()]
    release[order[0]]()
    release[order[0]]()
    expect(style.overflowAnchor, 'still held for the other').toBe('none')
    release[order[1]]()
    expect([style.minHeight, style.overflowAnchor]).toEqual(['', ''])
  })
})
