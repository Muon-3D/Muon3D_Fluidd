import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import stopPress from '../stop-press'

// KAN-13583: a stop button acts on press.

const send = vi.fn()
const show = () => mount({
  directives: { stopPress },
  data: () => ({ moved: false, printer: 'Oak' }),
  methods: { send, aim () {
    const to = (this as unknown as { printer: string }).printer
    return () => send(to)
  } },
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
    vi.runAllTimers()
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
    vi.runAllTimers()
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

  // Every order in which the click of an Oak press is sent again, with the page or list now on Maple.
  it.each([
    ['the window lost focus', () => { window.dispatchEvent(new Event('blur')) }],
    ['the pointer left the window', () => { mouse(window, 'mouseout') }],
    ['the right button was released first', () => { mouse(document.body, 'mouseup', { button: 2 }); vi.runAllTimers() }]
  ])('the late click goes to the printer pressed on: %s', (_why, between) => {
    mouse(button(w), 'mousedown')
    between()
    goTo('Maple')
    mouse(document.body, 'mouseup')
    mouse(button(w), 'click')
    expect(send.mock.calls).toEqual([['Oak'], ['Oak']])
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
    vi.runAllTimers()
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
  })

  it.each(['dragend', 'pointercancel'])('%s holds no click back', type => {
    mouse(button(w), 'mousedown')
    button(w).dispatchEvent(new Event(type, { bubbles: true }))
    mouse(button(w), 'click')
    expect(send).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['throws', () => { throw new Error('not yet') }],
    ['returns nothing', () => undefined]
  ])('an aim that %s at the press and works at the click: sent once', (_how, first) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const aim = vi.fn<[], unknown>().mockImplementationOnce(first).mockImplementation(() => () => send('Oak'))
    const el = document.body.appendChild(document.createElement('button'))
    stopPress.bind!(el, { value: aim } as never, {} as never, {} as never)
    press(el)
    expect(send.mock.calls).toEqual([['Oak']])
    stopPress.unbind!(el, {} as never, {} as never, {} as never)
    el.remove()
    vi.restoreAllMocks()
  })

  it('two quick clicks are two presses', () => {
    press(button(w))
    press(button(w))
    expect(send).toHaveBeenCalledTimes(2)
  })
})
