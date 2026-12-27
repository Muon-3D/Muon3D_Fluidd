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
  const place = { left: 1100, right: 1300, top: 430, bottom: 470 }
  const pressed = vi.fn()
  const byId = (id: string) => document.getElementById(id)!

  /** A press at `id`, which lies where the pointer is. Whether it did something. */
  const press = (id: string, x = 1255, y = 449, detail = 1) => {
    pressed.mockClear()
    byId(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX: x, clientY: y }))
    return pressed.mock.calls.length > 0
  }
  const elsewhere = () => press('page', 1388, 616)

  beforeEach(() => {
    vi.useFakeTimers()
    // What may lie under a menu that has closed, and the three dots of a card, of a row and of the header.
    document.body.innerHTML = `<div id="page"></div><button id="entry">Emergency stop</button>
      <button id="resume">Resume</button><a id="link" href="#">Birch</a><button id="more">More</button>
      <button class="hcard__more printer-more" id="card">⋯</button><button class="printer-more"><svg id="row"></svg></button><button data-stop-menu id="header"></button>`
    document.body.addEventListener('click', pressed)
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
    document.body.removeEventListener('click', pressed)
    document.body.innerHTML = ''
  })

  it('presses nothing that lies there now, however often it is pressed there', () => {
    dropPressAt(place)
    for (const id of ['resume', 'card', 'link', 'row']) {
      vi.advanceTimersByTime(100)
      expect(press(id), id).toBe(false)
    }
  })

  it('KAN-14142: the press that sent the stop, let go a few pixels beside its entry, lets no second one through', () => {
    const entry = byId('entry')
    const sent = vi.fn(() => dropPressAt(place))
    stopPress.bind!(entry, { value: () => sent } as never, {} as never, {} as never)
    entry.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 1255, clientY: 468 }))
    expect(sent).toHaveBeenCalledTimes(1)
    // Its own click, on what holds both the entry and the place it was let go at.
    press('page', 1255, 474)
    vi.advanceTimersByTime(200)
    expect(press('resume')).toBe(false)
    vi.advanceTimersByTime(200)
    expect(press('resume')).toBe(false)
    stopPress.unbind!(entry, {} as never, {} as never, {} as never)
  })

  it.each(['link', 'resume', 'more'])('KAN-14142: after a press elsewhere, what is no three dots of a printer still takes none there: %s', id => {
    dropPressAt(place)
    expect(elsewhere()).toBe(true)
    vi.advanceTimersByTime(100)
    expect(press(id)).toBe(false)
  })

  it.each(['card', 'row', 'header'])('KAN-14142: after a press elsewhere, another printer\'s three dots that lie there take theirs: %s', id => {
    dropPressAt(place)
    vi.advanceTimersByTime(100)
    elsewhere()
    vi.advanceTimersByTime(200)
    expect(press(id)).toBe(true)
    // That was all it was let go for.
    expect(press('resume')).toBe(false)
  })

  it('KAN-14142: a key in between is no press elsewhere', () => {
    dropPressAt(place)
    press('page', 0, 0, 0)
    expect(press('card')).toBe(false)
  })

  it('KAN-14142: after half a second everything there takes its press again', () => {
    for (const between of [() => {}, elsewhere]) {
      dropPressAt(place)
      between()
      vi.advanceTimersByTime(499)
      expect(press('resume')).toBe(false)
      vi.advanceTimersByTime(1)
      for (const id of ['resume', 'link', 'more', 'card']) expect(press(id), id).toBe(true)
    }
  })
})
