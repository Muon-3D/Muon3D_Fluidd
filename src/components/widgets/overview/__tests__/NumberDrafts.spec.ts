import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handMoveLock, headStatus, ownMotion } from '@/services/control/safe-move'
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
  { name: 'control', component: ControlHeat, selector: 'input[aria-label="Bed target"]', command: 'HEATER=heater_bed TARGET=70', live: '60' }
]

beforeEach(() => { headStatus.fresh = true })

afterEach(() => {
  resetSocket()
  handMoveLock.target = null
  ownMotion.until = 0
})

describe.each(cases)('$name draft', ({ component, name, selector, command, live }) => {
  const axis = name === 'position'
  async function edit () {
    const store = tileStore()
    if (name === 'chamber') store.getters['printer/getHeaters'].push({ name: 'chamber', prettyName: 'Chamber', target: 40, temperature: 30, maxTemp: 85 })
    const opts = tileMount(store, { attachTo: document.body, propsData: { size: 'S', kind: 'bed' } })
    const w = mount(component as typeof PositionTile, opts)
    if (name === 'chamber') await w.get('[id="heat.other-trigger"]').trigger('click')
    if (axis) await w.get('[data-tid="axis-edit-x"]').trigger('click')
    const input = w.get(selector)
    const el = input.element as HTMLInputElement
    el.focus()
    await input.setValue('70')
    const p = store.state.printer.printer
    const heater = store.getters['printer/getHeaters'][name === 'graph' ? 0 : name === 'chamber' ? 2 : 1]
    return { store, w, input, el, p, heater }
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
    expect(w.findAll('[role="status"].number-status').wrappers.map(s => s.text()).join('')).toBe('not sent')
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

  it.each(['printer', 'disconnect', 'printing', 'page'])('drops the draft on %s change', async how => {
    const { w, p, store } = await edit()
    if (how === 'printer') store.state.config.apiUrl = 'http://other.local'
    if (how === 'disconnect') store.getters['socket/getConnectionState'] = false
    if (how === 'printing') p.print_stats.state = 'printing'
    if (how === 'page') window.dispatchEvent(new Event('pagehide'))
    await Vue.nextTick()
    await Vue.nextTick()
    expect(w.find(tick).exists()).toBe(false)
    if (axis) expect(w.find(selector).exists()).toBe(false)
    else expect((w.get(selector).element as HTMLInputElement).value).not.toBe('70')
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('refuses a pending press before the new print state renders', async () => {
    const { w, p } = await edit()
    const button = w.get(tick).element as HTMLButtonElement
    p.print_stats.state = 'paused'
    button.click()
    await Vue.nextTick()
    expect(sent()).toEqual([])
    expect(w.find(tick).exists()).toBe(false)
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

it('edits axes independently, then drops an edit on loss of homing', async () => {
  const store = tileStore()
  const w = mount(PositionTile, { ...tileMount(store), attachTo: document.body })
  for (const axis of ['x', 'y']) {
    await w.get(`[data-tid="axis-edit-${axis}"]`).trigger('click')
    await w.get(`[data-tid="axis-input-${axis}"]`).setValue(axis === 'x' ? '80' : '90')
  }
  expect(w.findAll(tick)).toHaveLength(1)
  await w.get(tick).trigger('click')
  expect(sent()).toEqual([expect.stringContaining('G1 Y90 ')])
  const x = w.get('[data-tid="axis-input-x"]')
  expect((x.element as HTMLInputElement).value).toBe('80')
  await x.trigger('focus')
  store.state.printer.printer.toolhead.homed_axes = 'yz'
  await Vue.nextTick()
  expect(w.find(tick).exists()).toBe(false)
  expect(w.text()).toContain('not homed')
  expect(sent()).toHaveLength(1)
  w.destroy()
})

it('a step replaces only its own draft, a material replaces both', async () => {
  const w = mount(ControlHeat, tileMount(tileStore()))
  const bed = w.get('input[aria-label="Bed target"]')
  const nozzle = w.get('input[aria-label="Nozzle target"]')
  await bed.setValue('71')
  await nozzle.setValue('230')
  await w.get('[aria-label="Nozzle hotter"]').trigger('click')
  expect(sent()).toHaveLength(1)
  expect((nozzle.element as HTMLInputElement).value).toBe('215')
  expect((bed.element as HTMLInputElement).value).toBe('71')
  await nozzle.setValue('222')
  await w.get('[data-tid="material-PLA"]').trigger('click')
  expect(w.find(tick).exists()).toBe(false)
  expect((bed.element as HTMLInputElement).value).toBe('60')
  expect((nozzle.element as HTMLInputElement).value).toBe('215')
  w.destroy()
})

it('fits the visual viewport between the header, stop and tabs, and keeps keyboard focus', async () => {
  const viewport = Object.assign(new EventTarget(), { width: 320, height: 520, offsetLeft: 0, offsetTop: 0 })
  vi.stubGlobal('visualViewport', viewport)
  const w = mount(HeaterTile, { ...tileMount(tileStore()), propsData: { kind: 'bed' }, attachTo: document.body })
  const rect = (x: number, y: number, width: number, height: number) =>
    ({ left: x, top: y, width, height, right: x + width, bottom: y + height } as DOMRect)
  const bar = document.createElement('div')
  const tabs = document.createElement('div')
  const stop = document.createElement('button')
  bar.className = 'app-header'
  tabs.className = 'app-tab-bar__tabs'
  stop.dataset.tid = 'job-stop'
  bar.getBoundingClientRect = () => rect(0, 0, 320, 60)
  tabs.getBoundingClientRect = () => rect(0, 460, 320, 60)
  stop.getBoundingClientRect = () => rect(210, 310, 80, 42)
  document.body.append(bar, tabs, stop)
  try {
    const input = w.get('input')
    const el = input.element as HTMLInputElement
    el.focus()
    await input.setValue('75')
    const bubble = w.get('[data-tid="number-actions"]').element as HTMLElement
    const field = w.get('.numfield').element
    bubble.getBoundingClientRect = () => rect(0, 0, 216, 54)
    field.getBoundingClientRect = () => rect(220, 260, 92, 32)
    viewport.dispatchEvent(new Event('resize'))
    expect(bubble.style.visibility).toBe('visible')
    expect(parseFloat(bubble.style.left) + 216).toBeLessThanOrEqual(320)
    expect(parseFloat(bubble.style.top) + 54).toBeLessThanOrEqual(260)
    viewport.height = 300
    viewport.dispatchEvent(new Event('resize'))
    expect(parseFloat(bubble.style.top)).toBeGreaterThanOrEqual(60)
    expect(parseFloat(bubble.style.top) + 54).toBeLessThanOrEqual(300)
    expect(document.activeElement).toBe(el)
    expect(sent()).toEqual([])
  } finally {
    w.destroy()
    bar.remove()
    tabs.remove()
    stop.remove()
    vi.unstubAllGlobals()
  }
})

it('a second tap over the closed tick does not press a step underneath', async () => {
  const w = mount(ControlHeat, { ...tileMount(tileStore()), attachTo: document.body })
  await w.get('input[aria-label="Bed target"]').setValue('75')
  const button = w.get(tick).element
  button.getBoundingClientRect = () => ({ left: 180, top: 300, right: 224, bottom: 344 } as DOMRect)
  const tap = () => new MouseEvent('click', { bubbles: true, clientX: 200, clientY: 320, detail: 1 })
  button.dispatchEvent(tap())
  await Vue.nextTick()
  w.get('[aria-label="Bed hotter"]').element.dispatchEvent(tap())
  expect(sent()).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=75'])
  w.destroy()
})
