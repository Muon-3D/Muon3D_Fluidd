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

// The printer switcher's Bluetooth sheet mounts this stop, active while it is open, over whatever page is below.
it('with that sheet open over another printer\'s page, the key goes to that page\'s printer only', () => {
  const sheet = mount(SetupStop, { propsData: { client: null, active: true }, mocks: { $t: (k: string) => k }, stubs: { StopOctagon: true } })
  const stop = vi.spyOn(sheet.vm as any, 'stop').mockImplementation(() => {})
  const context = (path: string) => ({ $route: { path }, foreignPrinterRoute: false, emergencyStop: vi.fn() })

  const over = context('/p/walnut')
  press(over)
  expect(over.emergencyStop).toHaveBeenCalledTimes(1)
  expect(stop).not.toHaveBeenCalled()

  // A foreign printer's page takes the key itself: the app sends to nobody, the sheet neither.
  const foreign = { ...context('/p/newt'), foreignPrinterRoute: true }
  expect(press(foreign).defaultPrevented).toBe(false)
  expect(foreign.emergencyStop).not.toHaveBeenCalled()
  expect(stop).not.toHaveBeenCalled()

  // The same sheet's stop is what the key presses on a set-up's own page.
  const setup = context('/setup')
  press(setup)
  expect(stop).toHaveBeenCalledTimes(1)
  expect(setup.emergencyStop).not.toHaveBeenCalled()
  sheet.destroy()
})
