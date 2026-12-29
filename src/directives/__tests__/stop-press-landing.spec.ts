import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stopOnLanding } from '../stop-on-landing'
import stopPress from '../stop-press'

// KAN-13215 with KAN-13583: a stop has both, the finger that lands and the mouse that goes down.

const nothing = [{} as never, {} as never] as const

describe('a stop that a finger lands on and the mouse presses', () => {
  const send = vi.fn()
  let printer = 'Oak'
  let stop: HTMLButtonElement
  const aim = () => {
    const to = printer
    return () => send(to)
  }
  const sent = () => send.mock.calls.map(call => call[0])

  const mouse = (type: string, init: MouseEventInit = {}, at: EventTarget = stop) =>
    at.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1, ...init }))

  /** A finger, as the browser says it: the pointer first (left out while the page scrolls), then the touch. */
  function finger (type: 'touchstart' | 'touchend', { pointer = true } = {}) {
    if (type === 'touchstart' && pointer) {
      const down = new MouseEvent('pointerdown', { bubbles: true, button: 0 })
      Object.defineProperty(down, 'pointerType', { value: 'touch' })
      stop.dispatchEvent(down)
    }
    const one = { identifier: 1, target: stop, clientX: 50, clientY: 20 }
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperties(event, { changedTouches: { value: [one] }, touches: { value: type === 'touchstart' ? [one] : [] } })
    stop.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    vi.useFakeTimers()
    printer = 'Oak'
    stop = document.body.appendChild(document.createElement('button'))
    stop.getBoundingClientRect = () => ({ left: 0, right: 100, top: 0, bottom: 40 }) as DOMRect
    stopOnLanding.bind!(stop, { modifiers: {} } as never, ...nothing)
    stopPress.bind!(stop, { value: aim } as never, ...nothing)
  })

  afterEach(() => {
    stopOnLanding.unbind!(stop, { modifiers: {} } as never, ...nothing)
    stopPress.unbind!(stop, { value: aim } as never, ...nothing)
    stop.remove()
    vi.runAllTimers()
    vi.useRealTimers()
    send.mockClear()
  })

  it('a finger sends once, as it lands, for the printer the stop is for then', () => {
    finger('touchstart')
    printer = 'Maple'
    expect(finger('touchend').defaultPrevented).toBe(true)
    expect(sent()).toEqual(['Oak'])
  })

  it('the mouse sends once, as it goes down, and its click sends nothing though the list has moved', () => {
    mouse('mousedown')
    printer = 'Maple'
    mouse('mouseup')
    mouse('click')
    expect(sent()).toEqual(['Oak'])
  })

  it.each([
    ['with its pointer event', true],
    ['with none, as while the page scrolls', false]
  ])('a finger that lands while the mouse is held is a press of its own, %s, and the mouse\'s click still adds nothing', (_, pointer) => {
    mouse('mousedown')
    printer = 'Maple'
    finger('touchstart', { pointer })
    expect(sent()).toEqual(['Oak', 'Maple'])
    finger('touchend')
    vi.advanceTimersByTime(1500)
    mouse('mouseup')
    mouse('click')
    expect(sent()).toEqual(['Oak', 'Maple'])
  })

  it('a finger that lands right after a mouse press is not taken for that press\'s click', () => {
    mouse('mousedown')
    mouse('mouseup')
    finger('touchstart')
    expect(sent()).toEqual(['Oak', 'Oak'])
  })
})

/** Every tag of the app's templates that has `directive`. */
function tagsWith (directive: string): Array<{ file: string, tag: string }> {
  const files = (readdirSync('src', { recursive: true }) as string[]).map(name => name.replace(/\\/g, '/')).filter(name => name.endsWith('.vue'))
  return files.flatMap(file => {
    const template = readFileSync(`src/${file}`, 'utf8').split('<script')[0]
    // A tag's attributes may hold a ">" of their own, inside quotes.
    return [...template.matchAll(/<[a-z][\w-]*(?:"[^"]*"|[^">])*>/g)].map(m => m[0]).filter(tag => tag.includes(directive)).map(tag => ({ file, tag }))
  })
}

describe('every stop in the app', () => {
  const landing = tagsWith('v-stop-on-landing').filter(({ tag }) => !tag.includes('v-stop-on-landing.opener'))
  const press = tagsWith('v-stop-press')

  it('has both: the finger that lands and the mouse that goes down', () => {
    expect(landing.map(t => t.file).sort()).toEqual([
      'components/layout/CommandBar.vue',
      'components/layout/HeaderStop.vue',
      'components/layout/StopMenu.vue',
      'components/layout/StopNotice.vue',
      'components/muon-cloud/CloudAccountMenu.vue',
      'components/printers/HomeCardMenu.vue',
      'components/printers/TileActions.vue'
    ])
    expect(press).toEqual(landing)
  })

  it('sends by the press alone: its click handler is a key\'s, or for the rows that are no stop', () => {
    const clicks = press.map(({ tag }) => tag.match(/@click(?:\.\w+)*="([^"]*)"/)?.[1]).filter(Boolean)
    expect(clicks.sort()).toEqual([
      "command.id !== 'estop' && runAt(i)",
      'enterPress',
      'enterPress',
      "row.id !== 'estop' && activate(row)"
    ])
  })
})
