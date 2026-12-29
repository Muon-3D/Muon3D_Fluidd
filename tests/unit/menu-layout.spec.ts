import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inspectMenu } from '../../e2e/control/menu-layout'
import { pinMenu } from '@/services/control/pin-menu'

// The two browser projects at 1280 × 420. Replay the measured rectangles, not a jsdom layout.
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
    app.append(menu, other)
    menu.className = 'home-card-menu'
    const panel = document.createElement('div')
    panel.className = 'v-menu__content'
    menu.replaceChildren(panel)
    panel.append(stop)
    other.className = 'printer-more now__menu'
    other.setAttribute('aria-label', 'Printing options for M1')
    stop.getBoundingClientRect = () => new DOMRect(348, 80, 216, 44)
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => stop })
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
      : new DOMRect(348, 410, 216, 400)
    menu.firstElementChild!.getBoundingClientRect = menu.getBoundingClientRect
    pinMenu(menu, { least: 72, avoid: [box] })
    expect(menu.getBoundingClientRect().toJSON()).toMatchObject({ left: 348, top: 72, right: 564, bottom: 408 })
    expect(inspectMenu(stop, { dots, index: 1 })).toEqual({
      said: [],
      covered: [{ index: 0, name: 'Printing options for M1', x: 402 + width / 2, y: top + height / 2 }]
    })
  })
})
