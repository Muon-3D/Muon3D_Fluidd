import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handMoveLock, headStatus, ownMotion } from '@/services/control/safe-move'
import { cloudState } from '@/services/muon-cloud/state'
import ControlHeat from '@/components/control/ControlHeat.vue'
import PositionTile from '../tiles/PositionTile.vue'
import HeaterTile from '../tiles/HeaterTile.vue'
import GraphTile from '../tiles/GraphTile.vue'
import { resetSocket, sent, tileMount, tileStore } from './fixture'

vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))
vi.mock('@/services/printer-pages', async orig => ({ ...(await orig() as object), activeSlug: () => 'mock' }))

const tick = '[data-tid="number-send"]'
const discard = '[data-tid="number-discard"]'
const cases = [
  { name: 'position', component: PositionTile, selector: '[data-tid="axis-input-x"]', command: 'G1 X70 ', live: '100.0' },
  { name: 'heater', component: HeaterTile, selector: 'input', command: 'HEATER=heater_bed TARGET=70', live: '60' },
  { name: 'graph', component: GraphTile, selector: 'input', command: 'HEATER=extruder TARGET=70', live: '215' },
  { name: 'chamber', component: ControlHeat, selector: 'input[aria-label="Chamber target"]', command: 'HEATER=chamber TARGET=70', live: '40' },
  { name: 'nozzle', component: ControlHeat, selector: 'input[aria-label="Nozzle target"]', command: 'HEATER=extruder TARGET=70', live: '215' },
  { name: 'control', component: ControlHeat, selector: 'input[aria-label="Bed target"]', command: 'HEATER=heater_bed TARGET=70', live: '60' }
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  headStatus.fresh = true
})

afterEach(() => {
  vi.advanceTimersByTime(401)
  vi.useRealTimers()
  cloudState.account = null
  resetSocket()
  handMoveLock.target = null
  ownMotion.until = 0
})

describe.each(cases)('$name draft', ({ component, name, selector, command, live }) => {
  const axis = name === 'position'
  async function edit () {
    const store = tileStore()
    if (name === 'chamber') store.getters['printer/getHeaters'].push({ name: 'chamber', prettyName: 'Chamber', target: 40, temperature: 30, maxTemp: 85 })
    Vue.set(store.state, 'socket', { open: true, stalled: false })
    const opts = tileMount(store, { attachTo: document.body, propsData: { size: 'S', kind: 'bed' } })
    const route = Vue.observable({ path: '/control' })
    const w = mount(component as typeof PositionTile, opts)
    Object.defineProperty(w.vm, '$route', { value: route })
    if (name === 'chamber') await w.get('[id="heat.other-trigger"]').trigger('click')
    if (axis) await w.get('[data-tid="axis-edit-x"]').trigger('click')
    const input = w.get(selector)
    const el = input.element as HTMLInputElement
    el.focus()
    await input.setValue('70')
    const p = store.state.printer.printer
    const heater = store.getters['printer/getHeaters'][name === 'graph' || name === 'nozzle' ? 0 : name === 'chamber' ? 2 : 1]
    return { store, w, input, el, p, heater, route }
  }

  it.each(['Enter', 'tick', 'double tick'])('sends once by %s', async how => {
    const { w, input, el } = await edit()
    expect(document.activeElement).toBe(el)
    expect(w.get('[data-tid="number-actions"]').text()).toContain(live)
    if (how === 'Enter') await input.trigger('keydown.enter')
    else {
      const button = w.get(tick).element as HTMLButtonElement
      button.click()
      if (how === 'double tick') button.click()
    }
    await Vue.nextTick()
    expect(sent()).toEqual([expect.stringContaining(command)])
    expect(w.find(tick).exists()).toBe(false)
    w.destroy()
  })

  it('keeps the draft on Tab, blur, window and visibility changes and drops it on unmount', async () => {
    const { w, input, el } = await edit()
    await input.trigger('keydown.tab')
    el.blur()
    window.dispatchEvent(new Event('blur'))
    document.dispatchEvent(new Event('visibilitychange'))
    w.vm.$forceUpdate()
    await Vue.nextTick()
    expect(sent()).toEqual([])
    expect(el.value).toBe('70')
    expect(document.activeElement).toBe(w.get(tick).element)
    expect(w.get('.number-actions strong').text()).toBe('not sent')
    expect(w.get(tick).element.nextElementSibling).toBe(w.get(discard).element)
    w.destroy()
    expect(sent()).toEqual([])
  })

  it.each(['Escape', 'discard'])('restores a newer report with %s', async how => {
    const { w, input, el, p, heater } = await edit()
    if (axis) p.toolhead.position = [81, 87, 12, 0]
    else heater.target = 81
    await Vue.nextTick()
    expect(el.value).toBe('70')
    expect(w.get('[data-tid="number-actions"]').text()).toContain('81')
    if (how === 'Escape') await input.trigger('keydown.esc')
    else {
      await input.trigger('blur')
      await w.get(discard).trigger('click')
    }
    expect(w.find(tick).exists()).toBe(false)
    expect(axis ? w.get('[data-tid="axis-edit-x"]').text() : el.value).toContain('81')
    expect(sent()).toEqual([])
    w.destroy()
  })

  it.each(['printer', 'account', 'route', 'disconnect', 'api', 'closed', 'stalled', 'rights', 'ready', 'klippy',
    'stale', 'printing', 'filename', 'homing', 'page'])('drops the draft on %s change', async how => {
    const { w, p, store, route } = await edit()
    const button = w.get(tick).element as HTMLButtonElement
    if (how === 'account') Object.assign(cloudState, { account: { id: 'another' } })
    if (how === 'route') route.path = '/other'
    if (how === 'api') store.getters['socket/getApiConnected'] = false
    if (how === 'closed') store.state.socket.open = false
    if (how === 'stalled') store.state.socket.stalled = true
    if (how === 'rights') store.getters['auth/getAuthenticated'] = false
    if (how === 'ready') store.getters['printer/getKlippyReady'] = false
    if (how === 'klippy') store.getters['printer/getKlippyConnected'] = false
    if (how === 'stale') Vue.set(p, 'readingsStale', true)
    if (how === 'filename') p.print_stats.filename = 'other.gcode'
    if (how === 'homing') p.toolhead.homed_axes = 'xy'
    if (how === 'printer') store.state.config.apiUrl = 'http://other.local'
    if (how === 'disconnect') store.getters['socket/getConnectionState'] = false
    if (how === 'printing') p.print_stats.state = 'printing'
    if (how === 'page') window.dispatchEvent(new Event('pagehide'))
    button.click()
    await Vue.nextTick()
    await Vue.nextTick()
    expect(w.find(tick).exists()).toBe(false)
    if (axis) expect(w.find(selector).exists()).toBe(false)
    else expect((w.get(selector).element as HTMLInputElement).value).not.toBe('70')
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('ends an edit even if the part returns before the next render', async () => {
    const { w, p, store } = await edit()
    const button = w.get(tick).element as HTMLButtonElement
    if (axis || name === 'graph' || name === 'nozzle') {
      Vue.set(p, 'mcu toolhead', { non_critical_disconnected: true })
      p['mcu toolhead'].non_critical_disconnected = false
    } else {
      const heaters = store.getters['printer/getHeaters']
      const removed = heaters.pop()
      heaters.push(removed)
    }
    button.click()
    await Vue.nextTick()
    expect(w.find(tick).exists()).toBe(false)
    expect(sent()).toEqual([])
    w.destroy()
  })

  it.each([{ repeat: true }, { isComposing: true }, { keyCode: 229 }])('ignores Enter with %j', async flags => {
    const { w, el } = await edit()
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...flags })
    el.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(sent()).toEqual([])
    expect(w.find(tick).exists()).toBe(true)
    w.destroy()
  })

  it('checks the latest limit at the press', async () => {
    const { w, input, p, heater } = await edit()
    if (axis) p.toolhead.axis_maximum = [65, 174, 160]
    else heater.maxTemp = 65
    await Vue.nextTick()
    await w.get(tick).trigger('click')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(w.text()).toContain('65')
    expect(sent()).toEqual([])
    w.destroy()
  })
})

it('keeps the first draft through focus and replaces it on input, even across panels', async () => {
  const store = tileStore()
  const w = mount(PositionTile, tileMount(store, { attachTo: document.body }))
  const heat = mount(ControlHeat, tileMount(store, { attachTo: document.body }))
  await w.get('[data-tid="axis-edit-x"]').trigger('click')
  await w.get('input').setValue('80')
  const bed = heat.get('input[aria-label="Bed target"]')
  const el = bed.element as HTMLInputElement
  el.focus()
  await Vue.nextTick()
  expect(w.get('.number-actions').text()).toContain('not sent')
  await bed.setValue('71')
  expect(w.find(tick).exists()).toBe(false)
  expect(w.get('[data-tid="axis-edit-x"]').text()).toContain('100.0')
  expect(heat.get('.number-actions').text()).toContain('Bed target 60 °C')
  await heat.get('input[aria-label="Nozzle target"]').setValue('223')
  expect(el.value).toBe('60')
  expect(heat.get('.number-actions').text()).toContain('Nozzle target 215 °C')
  expect(sent()).toEqual([])
  heat.destroy()
  w.destroy()
})

it.each(['home-xy', 'home-all', 'motors-off', 'jog', 'live', 'extrude', 'adjust', 'load'])('ends a position edit when %s goes out with no change in reports', async action => {
  const w = mount(PositionTile, tileMount(tileStore(), { attachTo: document.body }))
  await w.get('[data-tid="axis-edit-x"]').trigger('click')
  await w.get('input').setValue('80')
  const button = w.get(tick).element as HTMLButtonElement
  if (action === 'jog') w.vm.moveBy('Y', 1)
  else if (action === 'live') w.vm.sendGcode('MUON_JOG X=75 Y=70 SPEED=10')
  else if (action === 'load') w.vm.sendGcode('LOAD_FILAMENT')
  else if (action === 'extrude') w.vm.sendExtrudeGcode(1, 5)
  else if (action === 'adjust') w.vm.adjustZ(-0.01)
  else await w.get('[data-tid="' + action + '"]').trigger('click')
  button.click()
  await Vue.nextTick()
  expect(sent()).toHaveLength(1)
  expect(sent()[0]).not.toContain('G1 X80')
  expect(w.find(tick).exists()).toBe(false)
  w.destroy()
})

it.each(['preset', 'cool', 'step'])('only a command for the same heater ends its draft (%s)', async action => {
  const w = mount(ControlHeat, tileMount(tileStore()))
  const bed = w.get('input[aria-label="Bed target"]')
  await bed.setValue('71')
  await w.get('[aria-label="Nozzle hotter"]').trigger('click')
  expect(w.find(tick).exists()).toBe(true)
  if (action === 'preset') await w.get('[data-tid="material-PLA"]').trigger('click')
  if (action === 'cool') await w.get('[data-cooling]').trigger('click')
  if (action === 'step') await w.get('[aria-label="Bed hotter"]').trigger('click')
  expect(w.find(tick).exists()).toBe(false)
  expect((bed.element as HTMLInputElement).value).toBe('60')
  expect(sent().join(' ')).not.toContain('TARGET=71')
  w.destroy()
})

it('checks current state at the press even without a reactive notification', async () => {
  const w = mount(PositionTile, tileMount(tileStore(), { attachTo: document.body }))
  await w.get('[data-tid="axis-edit-x"]').trigger('click')
  await w.get('input').setValue('80')
  headStatus.fresh = false
  await w.get(tick).trigger('click')
  expect(w.find(tick).exists()).toBe(false)
  expect(sent()).toEqual([])
  w.destroy()
})

it('only a keydown originating on the input sends, and consumes the draft before a second press', async () => {
  const w = mount(ControlHeat, tileMount(tileStore(), { attachTo: document.body }))
  const input = w.get('input')
  await input.setValue('230')
  const button = w.get(tick).element as HTMLButtonElement
  button.addEventListener('keydown', () => (input.element as HTMLInputElement).focus())
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(sent()).toEqual([])
  input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  button.click()
  expect(sent()).toEqual(['SET_HEATER_TEMPERATURE HEATER=extruder TARGET=230'])
  w.destroy()
})

it('drops all presses for 400 ms after the tick except on stops and captures a held pointer', async () => {
  const w = mount(ControlHeat, tileMount(tileStore(), { attachTo: document.body }))
  await w.get('input').setValue('222')
  const listen = vi.spyOn(window, 'addEventListener')
  await w.get(tick).trigger('click')
  const handler = listen.mock.calls.find(([type]) => String(type) === 'pointerdown')![1] as EventListener
  listen.mockRestore()
  const target = w.get('[aria-label="Bed hotter"]').element
  const press = (type: string) => target.dispatchEvent(new Event(type, { cancelable: true, bubbles: true }))
  vi.advanceTimersByTime(399)
  for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click']) expect(press(type)).toBe(false)
  expect(sent()).toHaveLength(1)
  const capture = vi.fn()
  document.body.setPointerCapture = capture
  handler({ target, type: 'pointerdown', isTrusted: true, pointerId: 7, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() } as unknown as Event)
  expect(capture).toHaveBeenCalledWith(7)
  Reflect.deleteProperty(document.body, 'setPointerCapture')
  for (const cls of ['app-header__stop', 'header-stop', 'stop-notice']) {
    target.classList.add(cls)
    expect(press('pointerdown')).toBe(true)
    target.classList.remove(cls)
  }
  for (const id of ['job-stop', 'trackpad-stop', 'command-estop']) {
    target.setAttribute('data-tid', id)
    expect(press('mousedown')).toBe(true)
  }
  target.removeAttribute('data-tid')
  target.setAttribute('data-stop-row', '')
  expect(press('touchstart')).toBe(true)
  target.removeAttribute('data-stop-row')
  vi.advanceTimersByTime(1)
  expect(press('click')).toBe(true)
  expect(sent()).toHaveLength(2)
  w.destroy()
})

it('does not apply a target from one file to another while printing', async () => {
  const store = tileStore({ printing: true })
  const w = mount(ControlHeat, tileMount(store, { attachTo: document.body }))
  const input = w.get('input')
  await input.setValue('230')
  const button = w.get(tick).element as HTMLButtonElement
  store.state.printer.printer.print_stats.filename = 'next.gcode'
  button.click()
  await Vue.nextTick()
  expect(w.find(tick).exists()).toBe(false)
  expect(sent()).toEqual([])
  w.destroy()
})

it.each(['stale', 'bed removed', 'incomplete report'])('does not retain new input while %s', async how => {
  const store = tileStore()
  const p = store.state.printer.printer
  const w = mount(ControlHeat, tileMount(store))
  const bed = w.get('input[aria-label="Bed target"]')
  if (how === 'stale') Vue.set(p, 'readingsStale', true)
  if (how === 'bed removed') Vue.set(p, 'bed_removal_detector', { bedRemoved: true })
  if (how === 'incomplete report') Vue.set(p, 'pendingHeaterFields', { heater_bed: ['target'] })
  await bed.setValue('71')
  expect(w.find(tick).exists()).toBe(false)
  await bed.trigger('keydown.enter')
  expect(sent()).toEqual([])
  w.destroy()
})

it('moves into page coordinates, clears cooling controls, resizes and leaves with its field', async () => {
  const page = document.createElement('div')
  page.className = 'muon-content'
  document.body.append(page)
  let resize!: () => void
  let visible!: (entries: { isIntersecting: boolean }[]) => void
  const observer = { observe: vi.fn(), disconnect: vi.fn() }
  vi.stubGlobal('ResizeObserver', vi.fn(fn => { resize = fn; return observer }))
  vi.stubGlobal('IntersectionObserver', vi.fn(fn => { visible = fn; return observer }))
  const rect = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height } as DOMRect)
  const w = mount(ControlHeat, tileMount(tileStore(), { attachTo: page.appendChild(document.createElement('div')) }))
  try {
    const field = w.get('input[aria-label="Bed target"]')
    page.getBoundingClientRect = () => rect(40, -100, 320, 800)
    field.element.closest('.numfield')!.getBoundingClientRect = () => rect(230, 180, 90, 32)
    field.element.closest('.heat__stepper')!.getBoundingClientRect = () => rect(52, 160, 296, 72)
    w.get('[data-cooling]').element.getBoundingClientRect = () => rect(52, 248, 296, 44)
    await field.setValue('72')
    const bubble = page.querySelector<HTMLElement>('.number-actions')!
    expect(bubble.parentElement).toBe(page)
    bubble.getBoundingClientRect = () => rect(0, 0, 240, 54)
    resize()
    expect(bubble.style.left).toBe('74px')
    expect(bubble.style.top).toBe('400px')
    page.getBoundingClientRect = () => rect(40, -100, 320, 400)
    resize()
    expect(bubble.style.top).toBe('198px')
    visible([{ isIntersecting: false }])
    expect(bubble.style.visibility).toBe('hidden')
    visible([{ isIntersecting: true }])
    await field.trigger('keydown.tab')
    expect(document.activeElement).toBe(bubble.querySelector(tick))
    w.destroy()
    expect(page.querySelector(tick)).toBeNull()
  } finally {
    page.remove()
    vi.unstubAllGlobals()
  }
})
