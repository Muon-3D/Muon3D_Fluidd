import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import SetupStop from '@/components/muon-setup/SetupStop.vue'

// KAN-12607: Ctrl+Shift+E stops the printer once a press, on a stale page too, and never again for being held down.
const press = (context: object, repeat = false) => {
  const event = new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, repeat, cancelable: true })
  ;(App as any).options.methods.onStopKey.call(context, event)
  return event
}

it('holding the shortcut is one press; letting go and pressing again is another', () => {
  const context = { enableKeyboardShortcuts: true, connection: { stale: true }, foreignPrinterRoute: false, $route: { path: '/' }, emergencyStop: vi.fn() }
  press(context)
  for (let i = 0; i < 30; i++) expect(press(context, true).defaultPrevented).toBe(true)
  expect(context.emergencyStop).toHaveBeenCalledTimes(1)
  press(context)
  expect(context.emergencyStop).toHaveBeenCalledTimes(2)
})

describe('KAN-13219 nothing takes the key before the stop', () => {
  const page = () => {
    const context = { enableKeyboardShortcuts: false, connection: { stale: false }, foreignPrinterRoute: false, $route: { path: '/' }, emergencyStop: vi.fn() }
    const listener = (event: KeyboardEvent) => (App as any).options.methods.onStopKey.call(context, event)
    window.addEventListener('keydown', listener, true)
    return { context, done: () => { window.removeEventListener('keydown', listener, true); document.body.innerHTML = '' } }
  }
  const key = (on: Element) => on.dispatchEvent(new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))

  it.each([
    ['a control that keeps its keys, as the trackpad\'s mode switch does', '<span><button id="on">Live</button></span>'],
    ['a text field', '<input id="on">'],
    ['an editor', '<div id="on" contenteditable="true" tabindex="0"></div>']
  ])('sends from %s, with keyboard shortcuts switched off', (_where, html) => {
    const { context, done } = page()
    document.body.innerHTML = html
    const on = document.getElementById('on')!
    const taken = vi.fn((event: Event) => event.stopPropagation())
    on.addEventListener('keydown', taken)
    key(on)
    expect(context.emergencyStop).toHaveBeenCalledTimes(1)
    expect(taken).not.toHaveBeenCalled()
    done()
  })
})

// The Bluetooth set-up window lies over any page: while it is open the key is its printer's, and the page's again once closed.
it('with that window open over another page, the key goes to the printer in the window; closed, to the page again', async () => {
  const sheet = mount(SetupStop, { propsData: { client: null, active: true, overPage: true } })
  const stop = vi.spyOn(sheet.vm as any, 'stop').mockImplementation(() => {})
  const context = (path: string, name = '') => ({ $route: { path, name }, foreignPrinterRoute: false, emergencyStop: vi.fn() })

  for (const over of [context('/', 'home'), context('/p/walnut'), { ...context('/p/newt'), foreignPrinterRoute: true }]) {
    stop.mockClear()
    expect(press(over).defaultPrevented).toBe(true)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(over.emergencyStop).not.toHaveBeenCalled()
  }

  await sheet.setProps({ active: false })
  stop.mockClear()
  const after = context('/p/walnut')
  press(after)
  expect(after.emergencyStop).toHaveBeenCalledTimes(1)
  expect(stop).not.toHaveBeenCalled()
  sheet.destroy()
})

// The set-up's page is known by its route, however its address was typed.
it('on a set-up\'s own page the key is that page\'s, by the route\'s name; over any other page it is that page\'s', () => {
  const held = mount(SetupStop, { propsData: { client: null } })
  const stop = vi.spyOn(held.vm as any, 'stop').mockImplementation(() => {})
  for (const [path, name] of [['/setup', 'setup'], ['/setup/', 'setup'], ['/Setup', 'setup'], ['/printers/new/8A7F/', 'new-printer']]) {
    stop.mockClear()
    const context = { $route: { path, name }, foreignPrinterRoute: false, emergencyStop: vi.fn() }
    press(context)
    expect([path, stop.mock.calls.length, context.emergencyStop.mock.calls.length]).toEqual([path, 1, 0])
  }
  stop.mockClear()
  const other = { $route: { path: '/setup/find', name: 'setup-find' }, foreignPrinterRoute: false, emergencyStop: vi.fn() }
  press(other)
  expect(stop).not.toHaveBeenCalled()
  expect(other.emergencyStop).toHaveBeenCalledTimes(1)
  held.destroy()
})
