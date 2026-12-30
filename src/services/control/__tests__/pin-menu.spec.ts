import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinMenu } from '../pin-menu'

// KAN-13215: a card's menu fits the window without moving the page, and lies over no other printer's three dots.

describe('where an open menu is held', () => {
  let menu: HTMLElement
  const drawn = (left: number, top: number, width: number, height: number) => {
    let first = true
    menu.getBoundingClientRect = () => {
      // Before, where it lies in its card; after, where it was put.
      if (first) {
        first = false
        return new DOMRect(left, top, width, height)
      }
      const px = (name: string) => parseFloat(menu.style.getPropertyValue(name))
      return new DOMRect(px('--pin-left'), px('--pin-top'), px('--pin-width'), px('--pin-room'))
    }
  }
  const place = () => ['--pin-left', '--pin-top', '--pin-width', '--pin-room'].map(name => parseFloat(menu.style.getPropertyValue(name)))
  const dots = (left: number, top: number) => new DOMRect(left, top, 44, 44)

  beforeEach(() => {
    menu = document.body.appendChild(document.createElement('div'))
    vi.stubGlobal('innerHeight', 700)
  })
  afterEach(() => {
    menu.remove()
    vi.unstubAllGlobals()
  })

  it('stays where it was drawn when it fits', () => {
    drawn(70, 200, 236, 300)
    expect(pinMenu(menu, { below: 100, least: 72 })).toBe(true)
    expect(place()).toEqual([70, 200, 236, 400])
  })

  it.each([['stands higher', 300, 300], ['but never above the top bar, and scrolls inside', 900, 72]])('one that would run below the window %s', (_, height, top) => {
    drawn(70, 500, 236, height)
    pinMenu(menu, { below: 100, least: 72 })
    expect(place()).toEqual([70, top, 236, 600 - top])
  })

  it('keeps off another printer\'s dots: narrower beside them, else below them, else shorter above them', () => {
    drawn(70, 200, 236, 300)
    pinMenu(menu, { below: 100, avoid: [dots(34, 300)] })
    expect(place().slice(0, 3)).toEqual([86, 200, 220])
    drawn(70, 420, 236, 400)
    pinMenu(menu, { below: 100, avoid: [dots(170, 330)] })
    expect(place()).toEqual([70, 382, 236, 218])
    drawn(70, 200, 236, 380)
    pinMenu(menu, { below: 100, avoid: [dots(170, 480)] })
    expect(place()).toEqual([70, 200, 236, 272])
  })

  it('with no tall menu beside, below or above, it is a short one on the roomier side, never half over the dots', () => {
    vi.stubGlobal('innerHeight', 420)
    // The page's own rules hold the menu at 120 and more, so the room above is counted from there.
    vi.stubGlobal('getComputedStyle', () => ({ top: '120px' }))
    for (const at of [214, 262]) {
      drawn(348, 120, 216, 240)
      pinMenu(menu, { least: 72, avoid: [dots(402, at)] })
      const [, top, , room] = place()
      const shown = Math.max(top, 120)
      const bottom = top + room
      expect(bottom - shown).toBeGreaterThanOrEqual(96)
      expect(shown >= at + 44 + 8 || bottom <= at - 8).toBe(true)
      expect(bottom).toBeLessThanOrEqual(408)
    }
  })

  it('with no room to keep off, Emergency stop is still whole and on the screen', () => {
    drawn(70, 500, 236, 300)
    pinMenu(menu, { below: 100, least: 72, avoid: [dots(170, 460)] })
    const [, top, , room] = place()
    expect(top).toBeGreaterThanOrEqual(72)
    expect(room).toBeGreaterThanOrEqual(96)
    expect(top + 44).toBeLessThanOrEqual(600)
  })
})
