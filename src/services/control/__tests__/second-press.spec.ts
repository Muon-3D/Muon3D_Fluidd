import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import stopPress from '@/directives/stop-press'
import { openingPress } from '../card-stop'
import { dropPressAt, dropSecondPress } from '../second-press'

// KAN-13614: opening a menu may move the page under the finger; a quick second press there does nothing.

describe('the second press where a menu\'s dots were', () => {
  const pressed = vi.fn()
  const place = { left: 100, right: 144, top: 200, bottom: 244 }
  let dots: HTMLElement
  let link: HTMLElement
  let isOpen = true

  const click = (at: Element, clientX = 122, clientY = 222, detail = 1) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX, clientY })
    at.dispatchEvent(event)
    return event
  }
  const open = (detail = 1) => dropSecondPress(openingPress({ detail, clientX: 122, clientY: 222 } as MouseEvent), dots, () => isOpen)

  beforeEach(() => {
    vi.useFakeTimers()
    isOpen = true
    document.body.innerHTML = '<a id="link">card</a><div role="menu"><button id="row">Pause</button></div><button id="stop"><span id="words">Emergency stop</span></button><div id="card"><button id="dots">More</button></div>'
    dots = document.getElementById('dots')!
    dots.getBoundingClientRect = () => place as DOMRect
    link = document.getElementById('link')!
    document.body.addEventListener('click', pressed)
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
    document.body.removeEventListener('click', pressed)
    document.body.innerHTML = ''
    pressed.mockClear()
  })

  it.each([['in the same spot', 122, 222], ['at the edge of the dots', 143, 201]])('presses nothing that lies there now: %s', (_, x, y) => {
    open()
    expect(click(link, x, y).defaultPrevented).toBe(true)
    expect(pressed).not.toHaveBeenCalled()
  })

  it.each([
    ['beside the dots', () => click(link, 160, 222)],
    ['by a key', () => click(link, 0, 0, 0)],
    ['in the menu', () => click(document.getElementById('row')!)]
  ])('a press %s is taken', (_, press) => {
    open()
    expect(press().defaultPrevented).toBe(false)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('a press on a stop is always taken', () => {
    const stop = document.getElementById('stop')!
    stopPress.bind!(stop, { value: () => () => {} } as never, {} as never, {} as never)
    open()
    click(document.getElementById('words')!)
    expect(pressed).toHaveBeenCalledTimes(1)
    stopPress.unbind!(stop, {} as never, {} as never, {} as never)
  })

  it('is over as soon as the menu has closed', () => {
    open()
    isOpen = false
    click(link)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the button itself', () => dots.remove()],
    ['the card it stands on', () => document.getElementById('card')!.remove()]
  ])('KAN-14119: is over as soon as %s has left the page, though its menu never closed', (_, leave) => {
    const close = vi.fn()
    for (const wait of [100, 700]) {
      document.body.appendChild(document.getElementById('card') ?? Object.assign(document.createElement('div'), { id: 'card' })).appendChild(dots)
      dropSecondPress(openingPress({ detail: 1, clientX: 122, clientY: 222 } as MouseEvent), dots, () => true, close)
      leave()
      vi.advanceTimersByTime(wait)
      expect(click(link).defaultPrevented).toBe(false)
    }
    expect(pressed).toHaveBeenCalledTimes(2)
    expect(close).not.toHaveBeenCalled()
  })

  it('after half a second a press there closes the menu, as one on the dots does, and opens nothing', () => {
    const close = vi.fn(() => { isOpen = false })
    dropSecondPress(openingPress({ detail: 1, clientX: 122, clientY: 222 } as MouseEvent), dots, () => isOpen, close)
    click(link)
    expect(close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(700)
    expect(click(link).defaultPrevented).toBe(true)
    expect(close).toHaveBeenCalledTimes(1)
    expect(pressed).not.toHaveBeenCalled()
    // The second half of a double press on it opens nothing either; after that every press is taken.
    vi.advanceTimersByTime(150)
    click(link)
    expect(pressed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(500)
    click(link)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('a menu closed and opened again has only its own half second: the first opening\'s rule went with it', () => {
    const close = vi.fn()
    const opens = () => dropSecondPress(openingPress({ detail: 1, clientX: 122, clientY: 222 } as MouseEvent), dots, () => isOpen, close)
    opens()
    // Closed by Escape; the press on the dots that opens it again, 1 s after the first.
    isOpen = false
    vi.advanceTimersByTime(1000)
    click(link)
    expect(pressed).toHaveBeenCalledTimes(1)
    isOpen = true
    opens()
    // The second half of a double press on that one is dropped, and does not close it.
    vi.advanceTimersByTime(120)
    expect(click(link).defaultPrevented).toBe(true)
    expect(close).not.toHaveBeenCalled()
  })

  it('is over after half a second, and never begins for a key', () => {
    open(0)
    click(link)
    expect(pressed).toHaveBeenCalledTimes(1)
    open()
    vi.advanceTimersByTime(500)
    click(link)
    expect(pressed).toHaveBeenCalledTimes(2)
  })
})

describe('the second press where a stop was pressed in a menu', () => {
  const pressed = vi.fn()
  const place = { left: 1100, right: 1300, top: 430, bottom: 470 }
  let dots: HTMLElement

  const click = (x: number, y: number, detail = 1) =>
    dots.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX: x, clientY: y }))

  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = '<button id="dots">More</button>'
    dots = document.getElementById('dots')!
    dots.addEventListener('click', pressed)
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
    document.body.innerHTML = ''
    pressed.mockClear()
  })

  it('presses nothing that lies there now, however often it is pressed there, and is over by itself', () => {
    dropPressAt(place)
    click(1205, 450)
    vi.advanceTimersByTime(200)
    click(1255, 449)
    expect(pressed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    click(1255, 449)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('KAN-14142: is over once something was pressed elsewhere: another printer\'s dots that come to lie there take their press', () => {
    dropPressAt(place)
    vi.advanceTimersByTime(100)
    click(1388, 616)
    vi.advanceTimersByTime(200)
    click(1255, 449)
    expect(pressed).toHaveBeenCalledTimes(2)
  })

  it('KAN-14142: a key in between is no press elsewhere', () => {
    dropPressAt(place)
    click(0, 0, 0)
    pressed.mockClear()
    click(1255, 449)
    expect(pressed).not.toHaveBeenCalled()
  })
})
