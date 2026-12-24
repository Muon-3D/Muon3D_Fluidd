import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stopOnLanding } from '@/directives/stop-on-landing'

type Finger = { identifier: number, target: Node, clientX: number, clientY: number }

/** KAN-13510: which landings on a stop send. Touches are made by hand, so an identifier can be reused. */
describe('v-stop-on-landing', () => {
  let stop: HTMLButtonElement
  let elsewhere: HTMLDivElement
  let presses: ReturnType<typeof vi.fn>
  const bound: HTMLElement[] = []
  const binding = { name: 'stop-on-landing', modifiers: {} } as never

  const button = () => {
    const el = document.body.appendChild(document.createElement('button'))
    el.getBoundingClientRect = () => ({ left: 0, right: 100, top: 0, bottom: 40 }) as DOMRect
    el.addEventListener('click', () => presses())
    stopOnLanding.bind!(el, binding, {} as never, {} as never)
    bound.push(el)
    return el
  }

  const on = (identifier: number, target: Node = stop): Finger => ({ identifier, target, clientX: 50, clientY: 20 })
  const away = (identifier: number, target: Node = elsewhere): Finger => ({ identifier, target, clientX: 500, clientY: 500 })

  function touch (type: string, changed: Finger[], touches: Finger[], el: HTMLElement = stop) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperties(event, { changedTouches: { value: changed }, touches: { value: touches } })
    el.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    presses = vi.fn()
    elsewhere = document.body.appendChild(document.createElement('div'))
    stop = button()
  })

  afterEach(() => {
    bound.splice(0).forEach(el => stopOnLanding.unbind!(el, binding, {} as never, {} as never))
    document.body.innerHTML = ''
  })

  it('sends as a finger lands, and calls off the browser click after the lift', () => {
    touch('touchstart', [on(1)], [on(1)])
    expect(presses).toHaveBeenCalledTimes(1)
    expect(touch('touchend', [on(1)], []).defaultPrevented).toBe(true)
  })

  it('two fingers at once are one press, and so is a finger joining one still over it', () => {
    touch('touchstart', [on(1), on(2)], [on(1), on(2)])
    touch('touchstart', [on(3)], [on(1), on(2), on(3)])
    expect(presses).toHaveBeenCalledTimes(1)
  })

  it.each([['the same identifier', 1], ['another one', 2]])('a cancelled touch holds nothing back: %s', (_, next) => {
    touch('touchstart', [on(1)], [on(1)])
    touch('touchcancel', [on(1)], [])
    touch('touchstart', [on(next)], [on(next)])
    expect(presses).toHaveBeenCalledTimes(2)
  })

  it('an identifier reused by a finger resting elsewhere holds nothing back, also with no cancel seen', () => {
    touch('touchstart', [on(1)], [on(1)])
    touch('touchstart', [on(2)], [away(1), on(2)])
    expect(presses).toHaveBeenCalledTimes(2)
  })

  it('a finger that slid off and is still down holds nothing back', () => {
    touch('touchstart', [on(1)], [on(1)])
    touch('touchstart', [on(2)], [away(1, stop), on(2)])
    expect(presses).toHaveBeenCalledTimes(2)
  })

  it('a stop drawn again while a finger rests takes a new landing', () => {
    touch('touchstart', [on(1)], [on(1)])
    const redrawn = button()
    touch('touchstart', [on(2, redrawn)], [on(1), on(2, redrawn)], redrawn)
    expect(presses).toHaveBeenCalledTimes(2)
  })

  it.each(['blur', 'visibilitychange'])('a finger down through %s is forgotten', type => {
    touch('touchstart', [on(1)], [on(1)])
    ;(type === 'blur' ? window : document).dispatchEvent(new Event(type))
    touch('touchstart', [on(2)], [on(1), on(2)])
    expect(presses).toHaveBeenCalledTimes(2)
    // Its lift still makes no second press of its own.
    expect(touch('touchend', [on(1)], [on(2)]).defaultPrevented).toBe(true)
  })
})
