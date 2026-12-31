import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import { dismissStop, stopState, useStopRoutes } from '@/services/control/emergency-stop'
import { createSetupClient } from '@/services/muon-setup/client'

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

// A printer's own page keeps the key for its printer, whatever window is open over it. Elsewhere it is the open window's.
describe('with the Bluetooth set-up window open', () => {
  const [A, B] = ['ab'.repeat(32), 'cd'.repeat(32)]
  const context = (path: string, printer?: string) =>
    ({ $route: { path, name: 'x', params: printer ? { printer } : {} }, $store: { state: {}, getters: {} }, foreignPrinterRoute: false, emergencyStop: vi.fn() })
  /** The window about printer `id`, its characters compared, with an open link. */
  const windowAbout = (id: string) => {
    const link = vi.fn(async () => new Response('{"result":"ok"}'))
    const client = createSetupClient({ transport: { fetch: link }, printerId: id, overBluetooth: true })
    const sheet = mount(SetupStop, { propsData: { client, printerId: id, active: true, overPage: true, name: 'New' } })
    return { link, sheet, stop: vi.spyOn(sheet.vm as any, 'stop') }
  }
  /** What the page at the address knows of its printer: its id, and no way of its own to it. */
  const pageIs = (id: string) => useStopRoutes({
    connected: () => ({ id: null }),
    pagePrinter: () => ({ id, apiUrl: '', name: 'Walnut', store: null }),
    ways: () => [],
    whoIsAt: async () => ({ who: 'unknown' }),
    anotherAt: () => false,
    namesGiven: () => [],
    nameOf: () => null
  } as never)
  afterEach(() => { useStopRoutes(null); dismissStop() })

  it('over the list, or a page of no printer, the key is the window\'s; closed, the page\'s again', async () => {
    const { sheet, stop } = windowAbout(B)
    stop.mockImplementation(async () => {})
    for (const over of [context('/'), context('/library')]) {
      stop.mockClear()
      expect(press(over).defaultPrevented).toBe(true)
      expect(stop).toHaveBeenCalledTimes(1)
      expect(over.emergencyStop).not.toHaveBeenCalled()
    }
    await sheet.setProps({ active: false })
    stop.mockClear()
    const after = context('/')
    press(after)
    expect(after.emergencyStop).toHaveBeenCalledTimes(1)
    expect(stop).not.toHaveBeenCalled()
    sheet.destroy()
  })

  it('over another printer\'s own page the key is that page\'s, and nothing goes to the printer in the window', async () => {
    const { sheet, stop, link } = windowAbout(B)
    pageIs(A)
    for (const path of ['/walnut-8987', '/walnut-8987/jobs', '/walnut-8987/slice']) {
      const over = context(path, 'walnut-8987')
      expect(press(over).defaultPrevented).toBe(true)
      expect(over.emergencyStop).toHaveBeenCalledTimes(1)
    }
    // A page whose printer takes no key here takes none for the window either.
    expect(press({ ...context('/newt-1a2b', 'newt-1a2b'), foreignPrinterRoute: true }).defaultPrevented).toBe(false)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(stop).not.toHaveBeenCalled()
    expect(link).not.toHaveBeenCalled()
    sheet.destroy()
  })

  it('over the page of the very printer in the window, that printer gets it, by the window\'s connection too', async () => {
    const { sheet, stop, link } = windowAbout(A)
    pageIs(A.toUpperCase())
    press(context('/walnut-8987', 'walnut-8987'))
    await vi.waitFor(() => { expect(link).toHaveBeenCalledWith('/printer/emergency_stop', expect.objectContaining({ method: 'POST' })) })
    await vi.waitFor(() => { expect([stopState.phase, stopState.printerName]).toEqual(['stopped', 'Walnut']) })
    expect(stop).not.toHaveBeenCalled()
    sheet.destroy()
  })

  it('over a printer\'s own page, where the window\'s connection cannot be read: the page\'s stop goes all the same', () => {
    const { sheet } = windowAbout(A)
    pageIs(A)
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const read = vi.spyOn(sheet.vm as any, 'waysTo').mockImplementation(() => { throw new Error('gone') })
    const over = context('/walnut-8987', 'walnut-8987')
    press(over)
    expect(read).toHaveBeenCalledTimes(1)
    expect(over.emergencyStop).toHaveBeenCalledTimes(1)
    said.mockRestore()
    sheet.destroy()
  })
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
