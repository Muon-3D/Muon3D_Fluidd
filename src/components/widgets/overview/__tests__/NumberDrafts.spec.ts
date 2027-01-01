import Vue from 'vue'
import { mount, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handMoveLock, headStatus, ownMotion } from '@/services/control/safe-move'
import { cloudState } from '@/services/muon-cloud/state'
import CommandBar from '@/components/layout/CommandBar.vue'
import ControlHeat from '@/components/control/ControlHeat.vue'
import PositionTile from '../tiles/PositionTile.vue'
import HeaterTile from '../tiles/HeaterTile.vue'
import GraphTile from '../tiles/GraphTile.vue'
import { numberDrafts } from '@/services/control/number-drafts'
import { WebSocketClient } from '@/plugins/socketClient'
import { SocketActions } from '@/api/socketActions'
import { tileMount, tileStore } from './fixture'

const wire = vi.fn()
const sent = (): string[] => wire.mock.calls.map(([packet]) => JSON.parse(packet).params?.script).filter(Boolean)
const store = tileStore()
store.state.socket = {}
const client = new WebSocketClient({ url: '', store: store as never })
client.connection = { readyState: 1, send: wire } as never
const previous = Vue.$socket
const notice = 'Not sent: the printer changed.'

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
  Vue.$socket = client
  wire.mockImplementation(() => client.requests.pop()?.resolve?.(true))
})

afterEach(() => {
  vi.advanceTimersByTime(4001)
  vi.useRealTimers()
  cloudState.account = null
  Vue.$socket = previous
  wire.mockReset()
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
    expect(w.get('.number-actions strong').text()).toBe(`70 ${axis ? 'mm' : '°C'} · not sent`)
    expect(w.get(tick).element.nextElementSibling).toBe(w.get(discard).element)
    w.destroy()
    expect(sent()).toEqual([])
  })

  it('what is still typed after the number ended starts no new one', async () => {
    const { w, p, input, el } = await edit()
    el.focus()
    if (axis) p.toolhead.position = [100, 87.5, 12.5, 0]
    else numberDrafts.active!.refuse()
    await Vue.nextTick()
    await Vue.nextTick()
    expect(w.text()).toContain(notice)
    if (!w.find(selector).exists()) return w.destroy()
    expect(el.readOnly).toBe(true)
    await input.trigger('keydown.enter')
    expect(sent()).toEqual([])
    // Pressed on purpose, it takes a new one at once.
    await input.trigger('pointerdown')
    expect(el.readOnly).toBe(false)
    expect(w.text()).not.toContain(notice)
    w.destroy()
  })

  it.each(['Escape', 'discard'])('restores the live value with %s', async how => {
    const { w, input, el } = await edit()
    if (how === 'Escape') await input.trigger('keydown.esc')
    else {
      await input.trigger('blur')
      await w.get(discard).trigger('click')
    }
    expect(w.find(tick).exists()).toBe(false)
    expect(axis ? w.get('[data-tid="axis-edit-x"]').text() : el.value).toContain(live)
    expect(w.text()).not.toContain(notice)
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('keeps ordinary reports and selects the new live value when the draft ends', async () => {
    const { w, p, heater, input, el } = await edit()
    heater.temperature++
    p.toolhead.position = [100, 87.05, 12.4, 0]
    if (!axis) {
      p.toolhead.homed_axes = 'xy'
      p.toolhead.homed_axes = 'xyz'
      p.toolhead.position = [81, 87, 12, 0]
      p.gcode_move.homing_origin = [0, 0, 1, 0]
    }
    await Vue.nextTick()
    expect(el.value).toBe('70')
    expect(w.find(tick).exists()).toBe(true)
    if (axis) p.toolhead.position = [81, 87, 12, 0]
    else heater.target = 81
    await Vue.nextTick()
    expect(el.value).toContain('81')
    expect(document.activeElement).toBe(el)
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, el.value.length])
    expect(w.get('.number-actions [role="status"]').text()).toBe(notice)
    expect(w.find('.number-actions button').exists()).toBe(false)
    await input.setValue('2')
    expect(w.text()).not.toContain(notice)
    expect(w.find(tick).exists()).toBe(true)
    w.destroy()
  })

  it.each(['printer', 'account', 'route', 'disconnect', 'api', 'closed', 'stalled', 'rights', 'ready', 'klippy',
    'stale', 'printing', 'filename', 'page', ...(axis ? ['homing', 'other axis', 'offset', 'origin'] : [])])('drops the draft on %s change', async how => {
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
    if (how === 'other axis') p.toolhead.position = [100, 87.051, 12.4, 0]
    if (how === 'offset') Vue.set(p.gcode_move, 'gcode_position', [99, 87, 12.4, 0])
    if (how === 'origin') p.gcode_move.homing_origin = [0, 0, 0, 0]
    if (how === 'homing') p.toolhead.homed_axes = 'xy'
    if (how === 'printer') store.state.config.apiUrl = 'http://other.local'
    if (how === 'disconnect') store.getters['socket/getConnectionState'] = false
    if (how === 'printing') p.print_stats.state = 'printing'
    if (how === 'page') window.dispatchEvent(new Event('pagehide'))
    button.click()
    await Vue.nextTick()
    await Vue.nextTick()
    expect(w.find(tick).exists()).toBe(false)
    if (w.find(selector).exists()) expect((w.get(selector).element as HTMLInputElement).value).not.toBe('70')
    expect(w.text()).toContain(notice)
    vi.advanceTimersByTime(3999)
    await Vue.nextTick()
    expect(w.text()).toContain(notice)
    vi.advanceTimersByTime(1)
    await Vue.nextTick()
    expect(w.text()).not.toContain(notice)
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
    expect(w.text()).toContain(notice)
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

it.each(['preset', 'cool', 'step', 'other'])('any heater command ends the draft (%s)', async action => {
  const w = mount(ControlHeat, tileMount(tileStore()))
  const bed = w.get('input[aria-label="Bed target"]')
  await bed.setValue('71')
  if (action === 'other') await w.get('[aria-label="Nozzle hotter"]').trigger('click')
  if (action === 'preset') await w.get('[data-tid="material-PLA"]').trigger('click')
  if (action === 'cool') await w.get('[data-cooling]').trigger('click')
  if (action === 'step') await w.get('[aria-label="Bed hotter"]').trigger('click')
  expect(w.find(tick).exists()).toBe(false)
  expect((bed.element as HTMLInputElement).value).toBe('60')
  expect(sent().join(' ')).not.toContain('TARGET=71')
  w.destroy()
})

it.each(['tick', 'Enter'])('checks current state at %s even without a reactive notification', async how => {
  const w = mount(PositionTile, tileMount(tileStore(), { attachTo: document.body }))
  await w.get('[data-tid="axis-edit-x"]').trigger('click')
  await w.get('input').setValue('80')
  headStatus.fresh = false
  if (how === 'tick') await w.get(tick).trigger('click')
  else await w.get('input').trigger('keydown.enter')
  expect(w.text()).toContain(notice)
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

const press = (target: Element, type = 'click', x = 50) => {
  const event = new MouseEvent(type, { clientX: x, clientY: 50, detail: 1, cancelable: true, bubbles: true })
  if (type === 'touchstart') Object.assign(event, { changedTouches: [{ clientX: x, clientY: 50 }] })
  return target.dispatchEvent(event)
}

it.each([tick, discard])('guards only the vacated actions, for a double press, after %s', async action => {
  const w = mount(ControlHeat, tileMount(tileStore(), { attachTo: document.body }))
  await w.get('input').setValue('222')
  w.get('.number-actions').element.getBoundingClientRect = () => new DOMRect(30, 30, 60, 60)
  await w.get(action).trigger('click')
  vi.advanceTimersByTime(50)
  const target = w.get('[aria-label="Bed hotter"]').element
  for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click']) {
    expect(press(target, type)).toBe(false)
    expect(press(target, type, 91)).toBe(true)
  }
  const answer = document.body.appendChild(document.createElement('button'))
  const answered = vi.fn()
  answer.onclick = answered
  answer.dataset.tid = 'confirm-ok'
  expect(press(answer, 'click', 20)).toBe(true)
  expect(answered).toHaveBeenCalledOnce()
  answer.dataset.stopOrCool = ''
  expect(press(answer)).toBe(true)
  delete answer.dataset.stopOrCool
  for (const id of ['job-stop', 'trackpad-stop', 'command-estop', 'command-cancel', 'heater-off', 'cool-down']) {
    answer.dataset.tid = id
    expect(press(answer)).toBe(true)
  }
  answer.remove()
  expect(press(w.get('[aria-label="Bed cooler"]').element)).toBe(true)
  expect(press(w.get('[data-cooling]').element)).toBe(true)
  expect(sent()).toContain('TURN_OFF_HEATERS')
  vi.advanceTimersByTime(449)
  expect(press(target)).toBe(false)
  vi.advanceTimersByTime(1)
  expect(press(target)).toBe(true)
  w.destroy()
})

it('lets Off cool the same heater 50 ms after accepting the target', async () => {
  const w = mount(HeaterTile, tileMount(tileStore(), { attachTo: document.body, propsData: { size: 'M', kind: 'bed' } }))
  await w.get('input').setValue('71')
  w.get('.number-actions').element.getBoundingClientRect = () => new DOMRect(30, 30, 60, 60)
  await w.get(tick).trigger('click')
  vi.advanceTimersByTime(50)
  press(w.get('[data-cooling]').element)
  expect(sent()).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=71', 'SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=0'])
  w.destroy()
})

it('keeps a status in the card when the heater row disappears', async () => {
  const store = tileStore()
  const w = mount(ControlHeat, tileMount(store))
  await w.get('input[aria-label="Bed target"]').setValue('71')
  store.getters['printer/getHeaters'].pop()
  await Vue.nextTick()
  expect(w.find(tick).exists()).toBe(false)
  expect(w.text()).toContain(notice)
  w.destroy()
})

it('leaves presses alone after a range error', async () => {
  const w = mount(ControlHeat, tileMount(tileStore(), { attachTo: document.body }))
  await w.get('input').setValue('999')
  w.get('.number-actions').element.getBoundingClientRect = () => new DOMRect(30, 30, 60, 60)
  await w.get(tick).trigger('click')
  expect(press(w.get('[aria-label="Bed hotter"]').element)).toBe(true)
  w.destroy()
})

it.each(['start', 'pause', 'resume', 'cancel', 'script', 'macro', 'stop'])('ends a draft immediately on %s before a report', async action => {
  const w = mount(ControlHeat, tileMount(tileStore()))
  await w.get('input[aria-label="Bed target"]').setValue('71')
  const button = w.get(tick).element as HTMLButtonElement
  if (action === 'start') SocketActions.printerPrintStart('file')
  if (action === 'pause') SocketActions.printerPrintPause()
  if (action === 'resume') SocketActions.printerPrintResume()
  if (action === 'cancel') SocketActions.printerPrintCancel()
  if (action === 'stop') SocketActions.printerEmergencyStop()
  if (action === 'script') {
    const options = tileMount(tileStore())
    const bar = shallowMount(CommandBar, {
      ...options,
      computed: { isMobileViewport: () => false, sectionContext: () => ({ foreign: false }), printerName: () => 'Printer' },
      data: () => ({ query: '>M140 S0' })
    })
    bar.vm.gcodeCommands[0].run()
    expect(sent()).toEqual(['M140 S0'])
    bar.destroy()
  }
  if (action === 'macro') w.vm.sendGcode('custom_macro')
  // Before any other press can come.
  await Promise.resolve()
  button.click()
  await Vue.nextTick()
  expect(wire).toHaveBeenCalledTimes(1)
  expect(w.text()).toContain(notice)
  w.destroy()
})

it('says why a move is refused, in the room its buttons had', async () => {
  const w = mount(PositionTile, tileMount(tileStore()))
  await w.get('[data-tid="axis-edit-x"]').trigger('click')
  await w.get('[data-tid="axis-input-x"]').setValue('70')
  const panel = w.vm as any
  vi.spyOn(panel, 'moveRefusal').mockReturnValue('Keep clear of the notch.')
  await w.get(tick).trigger('click')
  await Vue.nextTick()
  expect(w.text()).toContain('Not sent: Keep clear of the notch.')
  expect(w.find('.number-actions--notice .number-actions__info').exists()).toBe(true)
  expect(sent()).toEqual([])
  w.destroy()
})

it('keeps the room of "not sent" while typing, and of an ended number while something is pressed', async () => {
  const page = document.body.appendChild(document.createElement('div'))
  page.className = 'muon-content'
  const w = mount(ControlHeat, tileMount(tileStore(), { attachTo: page.appendChild(document.createElement('div')) }))
  const field = w.get('input')
  ;(field.element as HTMLInputElement).focus()
  await field.setValue('230')
  const lines = () => w.findAll('.number-actions__info > *').length
  const typing = lines()
  ;(field.element as HTMLInputElement).blur()
  await Vue.nextTick()
  expect(lines()).toBe(typing)
  numberDrafts.active!.refuse()
  await Vue.nextTick()
  const real = document.querySelector
  let pressed: Element | null = page
  document.querySelector = ((q: string) => q === '.muon-content :active' ? pressed : real.call(document, q)) as typeof real
  vi.advanceTimersByTime(4200)
  await Vue.nextTick()
  expect(w.text()).toContain(notice)
  pressed = null
  vi.advanceTimersByTime(300)
  await Vue.nextTick()
  expect(w.text()).not.toContain(notice)
  document.querySelector = real
  w.destroy()
  page.remove()
})

it('dispatches a stop before notifying the field and preserves the answer if the field throws', async () => {
  const refuse = vi.fn(() => { throw new Error('field unavailable') })
  numberDrafts.active = { refuse }
  try {
    await expect(SocketActions.printerEmergencyStop()).resolves.toBe(true)
    expect(wire.mock.invocationCallOrder[0]).toBeLessThan(refuse.mock.invocationCallOrder[0])
  } finally {
    numberDrafts.active = undefined
  }
})

it.each(['filename', 'job id', 'elapsed time'])('does not reuse a target across jobs when the %s changes', async how => {
  const store = tileStore({ printing: true })
  const stats = store.state.printer.printer.print_stats
  const job = { filename: stats.filename, status: 'in_progress', job_id: 'a' }
  Vue.set(store.state, 'history', { jobs: [job] })
  const w = mount(ControlHeat, tileMount(store, { attachTo: document.body }))
  const input = w.get('input')
  await input.setValue('230')
  const button = w.get(tick).element as HTMLButtonElement
  stats.total_duration++
  await Vue.nextTick()
  expect(w.find(tick).exists()).toBe(true)
  if (how === 'filename') stats.filename = 'next.gcode'
  if (how === 'job id') job.job_id = 'b'
  if (how === 'elapsed time') stats.total_duration = 0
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

it.each([tick, discard])('opens again in the same field after %s', async action => {
  const page = document.body.appendChild(document.createElement('div'))
  page.className = 'muon-content'
  const scroll = vi.fn()
  HTMLElement.prototype.scrollIntoView = scroll
  const w = mount(ControlHeat, tileMount(tileStore(), { attachTo: page.appendChild(document.createElement('div')) }))
  try {
    const field = w.get('input')
    await field.setValue('230')
    await w.get(action).trigger('click')
    await field.setValue('0')
    expect(w.get(tick).element.closest('.muon-content')).toBe(page)
    expect(scroll).toHaveBeenCalledTimes(2)
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ block: 'nearest' }))
  } finally {
    w.destroy()
    page.remove()
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  }
})
