import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import stopPress from '../stop-press'
import { stopState } from '@/services/control/emergency-stop'

// KAN-13583: a stop button acts on press.

const send = vi.fn()
const show = () => mount({
  directives: { stopPress },
  data: () => ({ moved: false, printer: 'Oak' }),
  methods: {
    send,
    aim () {
      const to = (this as unknown as { printer: string }).printer
      return () => send(to)
    }
  },
  template: `
    <div>
      <button v-if="!moved" key="a" v-stop-press="aim">STOP</button>
      <p v-else>gone</p>
      <button key="b" v-if="moved" v-stop-press="aim">STOP</button>
    </div>`
}, { attachTo: document.body })

const mouse = (target: EventTarget, type: string, init: MouseEventInit = {}) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, detail: 1, ...init }))
const button = (w: ReturnType<typeof show>) => w.find('button').element

/** A press as the browser sends it: down, up, then the click. */
function press (el: Element) {
  mouse(el, 'mousedown')
  mouse(el, 'mouseup')
  mouse(el, 'click')
}
/** Down on the button, released somewhere else: no click. */
function dragOff (el: Element) {
  mouse(el, 'mousedown')
  mouse(document.body, 'mouseup')
}

describe('a stop button', () => {
  let w: ReturnType<typeof show>
  beforeEach(() => {
    vi.useFakeTimers()
    w = show()
  })
  afterEach(() => {
    w.destroy()
    vi.runAllTimers()
    vi.useRealTimers()
    send.mockClear()
  })

  it('sends on press, before the release', () => {
    mouse(button(w), 'mousedown')
    expect(send).toHaveBeenCalledOnce()
  })

  it('a normal click sends once', () => {
    press(button(w))
    expect(send).toHaveBeenCalledOnce()
  })

  it.each([1, 2])('button %s of the mouse sends nothing', which => {
    mouse(button(w), 'mousedown', { button: which })
    mouse(button(w), 'mouseup', { button: which })
    expect(send).not.toHaveBeenCalled()
  })

  it('replaced between down and up: sent once', async () => {
    mouse(button(w), 'mousedown')
    ;(w.vm as unknown as { moved: boolean }).moved = true
    await w.vm.$nextTick()
    mouse(button(w), 'mouseup')
    expect(send).toHaveBeenCalledOnce()
  })

  it('down, dragged off, up: sent once', () => {
    dragOff(button(w))
    // The release outside settles; not the press's 10 s running out.
    vi.advanceTimersByTime(50)
    expect(send).toHaveBeenCalledOnce()
  })

  it('the keyboard sends once, also right after a press that was dragged off', () => {
    dragOff(button(w))
    send.mockClear()
    mouse(button(w), 'click', { detail: 0 })
    expect(send).toHaveBeenCalledOnce()
  })

  it('a click with no press before it sends once, as a screen reader\'s does', () => {
    mouse(button(w), 'click', { detail: 0 })
    mouse(button(w), 'click')
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a later click is not held back by a press that was dragged off', () => {
    dragOff(button(w))
    // The release outside settles; not the press's 10 s running out.
    vi.advanceTimersByTime(50)
    send.mockClear()
    mouse(button(w), 'click')
    expect(send).toHaveBeenCalledOnce()
  })

  it('a window that loses focus while pressed holds no click back', () => {
    mouse(button(w), 'mousedown')
    window.dispatchEvent(new Event('blur'))
    send.mockClear()
    mouse(button(w), 'click')
    expect(send).toHaveBeenCalledOnce()
  })

  const goTo = (printer: string) => { (w.vm as unknown as { printer: string }).printer = printer }

  it.each([
    ['the window lost focus', () => { window.dispatchEvent(new Event('blur')) }],
    ['the pointer left the window and came back', () => { mouse(window, 'mouseout'); mouse(window, 'mousemove', { buttons: 1 }) }]
  ])('held, %s, released on the stop: the first printer, once', (_why, between) => {
    mouse(button(w), 'mousedown')
    between()
    goTo('Maple')
    mouse(button(w), 'mouseup')
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Oak']])
  })

  it.each([2, 3])('button %s released with the left held: the late click goes to the printer pressed on', which => {
    mouse(button(w), 'mousedown')
    mouse(document.body, 'mouseup', { button: which })
    vi.advanceTimersByTime(1)
    goTo('Maple')
    mouse(button(w), 'mouseup')
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Oak'], ['Oak']])
  })

  it.each([
    ['released outside the window', () => { mouse(window, 'mouseout'); mouse(document.body, 'mouseup'); vi.advanceTimersByTime(1) }],
    ['released where the page did not see it, then the mouse moved', () => { mouse(document.body, 'mousemove', { buttons: 0 }) }],
    ['the mouse went down again elsewhere', () => { mouse(document.body, 'pointerdown') }],
    ['ten seconds went by', () => { vi.advanceTimersByTime(10_000) }]
  ])('%s: a later click with no press of its own takes the current printer', (_why, over) => {
    mouse(button(w), 'mousedown')
    over()
    goTo('Maple')
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Oak'], ['Maple']])
  })

  it('a finger elsewhere, and its cancel, leave a held mouse press alone', () => {
    const finger = (target: EventTarget, type: string) => {
      const event = new MouseEvent(type, { bubbles: true })
      Object.defineProperty(event, 'pointerType', { value: 'touch' })
      target.dispatchEvent(event)
    }
    mouse(button(w), 'mousedown')
    goTo('Maple')
    finger(document.body, 'pointerdown')
    finger(document.body, 'pointercancel')
    finger(button(w), 'pointercancel')
    mouse(button(w), 'mouseup')
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Oak']])
  })

  it.each(['blur', 'mouseout'])('after a %s, a click with no press and no release before it takes the current printer', type => {
    mouse(button(w), 'mousedown')
    if (type === 'blur') window.dispatchEvent(new Event(type))
    else mouse(window, type)
    goTo('Maple')
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Oak'], ['Maple']])
  })

  it('the keyboard, and a click with no press before it, take the current printer', () => {
    dragOff(button(w))
    // The release outside settles; not the press's 10 s running out.
    vi.advanceTimersByTime(50)
    goTo('Maple')
    send.mockClear()
    mouse(button(w), 'click', { detail: 0 })
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Maple'], ['Maple']])
  })

  it('the printer is fixed as the pointer goes down, before the mouse events of a tap', () => {
    button(w).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    goTo('Maple')
    press(button(w))
    expect(send.mock.calls).toEqual([['Oak']])
  })

  it('a send that throws at the press leaves its click to send', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    send.mockImplementationOnce(() => { throw new Error('nothing left') })
    press(button(w))
    expect(send.mock.calls).toEqual([['Oak'], ['Oak']])
    vi.restoreAllMocks()
  })

  it.each(['dragend', 'pointercancel'])('%s holds no click back', type => {
    mouse(button(w), 'mousedown')
    button(w).dispatchEvent(new Event(type, { bubbles: true }))
    mouse(button(w), 'click')
    expect(send).toHaveBeenCalledTimes(2)
  })

  const bound = (aim: unknown) => {
    const el = document.body.appendChild(document.createElement('button'))
    stopPress.bind!(el, { value: aim } as never, {} as never, {} as never)
    return el
  }
  const unbound = (el: HTMLElement) => {
    stopPress.unbind!(el, {} as never, {} as never, {} as never)
    el.remove()
    stopState.phase = 'idle'
    vi.restoreAllMocks()
  }

  it.each([
    ['throws', () => { throw new Error('no printer') }],
    ['returns nothing', () => undefined]
  ])('an aim that %s every time: nothing sent, and the notice says so', (_how, broken) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    stopState.phase = 'idle'
    const el = bound(broken)
    mouse(el, 'mousedown')
    expect([stopState.phase, stopState.why]).toEqual(['failed', 'unsent'])
    mouse(el, 'mouseup')
    mouse(el, 'click')
    expect(send).not.toHaveBeenCalled()
    expect([stopState.phase, stopState.why]).toEqual(['failed', 'unsent'])
    unbound(el)
  })

  it('a failed press dragged off does not keep a later failing click quiet', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = bound(() => { throw new Error('no printer') })
    mouse(el, 'mousedown')
    mouse(document.body, 'mouseup')
    vi.advanceTimersByTime(1)
    stopState.phase = 'idle'
    mouse(el, 'click', { detail: 0 })
    expect([stopState.phase, stopState.why]).toEqual(['failed', 'unsent'])
    unbound(el)
  })

  it.each([
    ['soon after the touch', false],
    ['marked as a touch\'s', true]
  ])('the mouse events made of a touch elsewhere leave a held mouse press alone: %s', (_how, marked) => {
    const made = (target: EventTarget, type: string, extra: Record<string, unknown>, init: MouseEventInit = {}) => {
      const event = new MouseEvent(type, { bubbles: true, button: 0, ...init })
      for (const [key, value] of Object.entries(extra)) Object.defineProperty(event, key, { value })
      target.dispatchEvent(event)
    }
    mouse(button(w), 'mousedown')
    goTo('Maple')
    made(document.body, 'pointerdown', { pointerType: 'touch' })
    if (marked) vi.advanceTimersByTime(1001)
    const touch = marked ? { sourceCapabilities: { firesTouchEvents: true } } : {}
    made(document.body, 'mousemove', touch)
    made(document.body, 'mousedown', touch)
    made(document.body, 'mouseup', touch)
    vi.advanceTimersByTime(marked ? 1 : 1001)
    mouse(button(w), 'mouseup')
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Oak']])
  })

  it('a target taken at pointer-down more than 1 s earlier is taken again', () => {
    button(w).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    vi.advanceTimersByTime(1001)
    goTo('Maple')
    press(button(w))
    expect(send.mock.calls).toEqual([['Maple']])
  })

  it('an aim that fails at the press and works at the click: sent once, and the notice is gone', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    stopState.phase = 'idle'
    let broken = true
    const el = bound(() => {
      if (broken) throw new Error('not yet')
      return () => { stopState.phase = 'sending'; send('Oak') }
    })
    mouse(el, 'mousedown')
    expect([stopState.phase, stopState.why]).toEqual(['failed', 'unsent'])
    broken = false
    mouse(el, 'mouseup')
    mouse(el, 'click')
    expect(send.mock.calls).toEqual([['Oak']])
    expect(stopState.phase).toBe('sending')
    unbound(el)
  })

  it('two quick clicks are two presses', () => {
    press(button(w))
    press(button(w))
    expect(send).toHaveBeenCalledTimes(2)
  })
})
