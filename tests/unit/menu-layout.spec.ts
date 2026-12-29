import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inspectMenu } from '../../e2e/control/menu-layout'
import { pinMenu } from '@/services/control/pin-menu'

// Replay the two sets of reported rectangles at 1280 × 420. jsdom itself has no layout.
describe('KAN-13957 switching printers with a full-height card menu', () => {
  const dots = '.printer-more'
  const app = document.createElement('div')
  const menu = document.createElement('div')
  const stop = document.createElement('button')
  const other = document.createElement('button')
  beforeEach(() => {
    vi.stubGlobal('innerHeight', 420)
    vi.stubGlobal('__seen', ['348,80,216,44'])
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1280)
    document.body.append(app)
    app.className = 'now--wide'
    app.append(menu, other)
    menu.className = 'home-card-menu'
    const panel = document.createElement('div')
    panel.className = 'v-menu__content'
    menu.replaceChildren(panel)
    panel.append(stop)
    other.className = 'printer-more now__menu'
    other.setAttribute('aria-label', 'Printing options for M1')
    stop.getBoundingClientRect = () => new DOMRect(348, panel.getBoundingClientRect().top + 8, 216, 44)
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (_: number, y: number) => y <= stop.getBoundingClientRect().bottom ? stop : panel })
  })
  afterEach(() => {
    app.remove()
    menu.removeAttribute('data-pinned')
    Reflect.deleteProperty(document, 'elementFromPoint')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([[226, 20, 40], [222, 44, 44]])('requires an outside press and another press at the original dots at y=%i', (top, width, height) => {
    const box = new DOMRect(402, top, width, height)
    other.getBoundingClientRect = () => box
    const px = (key: string) => parseFloat(menu.style.getPropertyValue('--pin-' + key))
    menu.getBoundingClientRect = () => menu.hasAttribute('data-pinned')
      ? new DOMRect(px('left'), px('top'), px('width'), px('room'))
      : new DOMRect(348, box.bottom + 144, 216, 400)
    menu.firstElementChild!.getBoundingClientRect = menu.getBoundingClientRect
    pinMenu(menu, { least: 72, avoid: [box] })
    expect(menu.getBoundingClientRect().toJSON()).toMatchObject({ left: 348, top: 72, right: 564, bottom: 408 })
    expect(inspectMenu(stop, { dots, index: 1 }).said).toHaveLength(1)
    expect(inspectMenu(stop, { dots, index: 1, switching: true })).toEqual({
      said: [],
      covered: [{ index: 0, name: 'Printing options for M1', x: 402 + width / 2, y: top + height / 2 }]
    })

    // The next fifth of a window leaves room below. The original menu must now clear all dots.
    menu.removeAttribute('data-pinned')
    box.y -= window.innerHeight / 5
    pinMenu(menu, { least: 72, avoid: [box] })
    expect(menu.getBoundingClientRect().top).toBe(box.bottom + 8)
    expect(inspectMenu(stop, { dots, index: 1 })).toEqual({ said: [], covered: [] })
  })

  it.each([
    ['the opener itself', 0, 226, 80],
    ['the stop over another button', 1, 226, 183],
    ['room above the button', 1, 230, 80],
    ['room below the button', 1, 210, 80]
  ] as const)('still fails for %s', (_, index, top, stopTop) => {
    menu.setAttribute('data-pinned', '')
    menu.firstElementChild!.getBoundingClientRect = () => new DOMRect(348, 72, 216, 336)
    other.getBoundingClientRect = () => new DOMRect(402, top, 20, 40)
    stop.getBoundingClientRect = () => new DOMRect(348, stopTop, 216, 44)
    const result = inspectMenu(stop, { dots, index, switching: true })
    expect(result.covered).toEqual([])
    expect(result.said).toContainEqual(expect.stringMatching(/^over /))
  })
})
