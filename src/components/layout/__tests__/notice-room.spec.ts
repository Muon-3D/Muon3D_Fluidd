import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import StopNotice from '../StopNotice.vue'
import { stopState } from '@/services/control/emergency-stop'

vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))

const root = document.documentElement
const edge = () => root.style.getPropertyValue('--notice-edge')
const view = Object.assign(new EventTarget(), { height: 568, width: 320, offsetTop: 0, offsetLeft: 0 })
let resize: () => void
let wrapper: ReturnType<typeof shallowMount>
let bottom = 201.25
const press = (el: Element, type: string, pointerId = 1) =>
  el.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerId }))

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(view, { height: 568, offsetTop: 0 })
  bottom = 201.25
  vi.stubGlobal('visualViewport', view)
  vi.stubGlobal('ResizeObserver', class {
    constructor (run: () => void) { resize = run }
    observe () {}
    disconnect () {}
  })
  document.body.innerHTML = '<header class="app-header"></header><button class="printer-more"></button>'
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.app-header')) return new DOMRect(0, 0, 320, 68)
    if (this.matches('.printer-more')) return new DOMRect(248, 800, 44, 44)
    if (this.matches('.stop-notice')) return new DOMRect(12, 76, 220, bottom - 76)
    return new DOMRect(0, 90, 200, 44)
  })
  stopState.phase = 'idle'
  wrapper = shallowMount(StopNotice, { attachTo: document.body })
})

afterEach(() => {
  wrapper.destroy()
  document.body.replaceChildren()
  stopState.phase = 'idle'
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function show () {
  stopState.phase = 'failed'
  await wrapper.vm.$nextTick()
  return wrapper.element as HTMLElement
}

it('shares the measured lower edge, including fractional pixels, until dismissal', async () => {
  expect(edge()).toBe('')
  await show()
  expect(edge()).toBe('202px')
  bottom = 180
  resize()
  expect(edge()).toBe('180px')
  stopState.phase = 'idle'
  await wrapper.vm.$nextTick()
  expect(edge()).toBe('')
  resize()
  expect(edge()).toBe('')
})

it('keeps the header and every row’s menu column clear and follows the visual viewport', async () => {
  const el = await show()
  expect(el.style.top).toBe('76px')
  expect(parseFloat(el.style.left) + parseFloat(el.style.width)).toBeLessThanOrEqual(240)
  const height = parseFloat(el.style.height)
  view.height = 330
  view.dispatchEvent(new Event('resize'))
  expect(parseFloat(el.style.height)).toBeLessThan(height)
  expect(parseFloat(el.style.height)).toBeLessThanOrEqual(110)
  expect(root.style.getPropertyValue('--notice-bottom')).toBe('330px')
  view.offsetTop = 100
  view.dispatchEvent(new Event('scroll'))
  expect(el.style.top).toBe('108px')
  wrapper.destroy()
  view.dispatchEvent(new Event('resize'))
  expect(edge()).toBe('')
  expect(root.style.getPropertyValue('--notice-bottom')).toBe('')
})

it('keeps an existing dialog in place on arrival until 600 ms from landing', async () => {
  const dialog = document.createElement('div')
  dialog.className = 'v-dialog__content'
  const button = dialog.appendChild(document.createElement('button'))
  document.body.appendChild(dialog)
  press(button, 'pointerdown')
  const el = await show()
  expect(parseFloat(el.style.top)).toBeGreaterThan(134)
  press(button, 'pointerup')
  vi.advanceTimersByTime(599)
  expect(root.classList.contains('has-notice')).toBe(false)
  vi.advanceTimersByTime(1)
  expect(root.classList.contains('has-notice')).toBe(true)
  expect(el.style.top).toBe('76px')
})

it('holds changes through overlapping pointers, including a long press and cancellation', async () => {
  const el = await show()
  press(el, 'pointerdown')
  press(el, 'pointerdown', 2)
  bottom = 240
  resize()
  press(el, 'pointerup', 2)
  vi.advanceTimersByTime(700)
  expect(edge()).toBe('202px')
  press(el, 'pointercancel')
  expect(edge()).toBe('240px')
})

it('uses a shorter gap when a menu row is held in the middle of the view', async () => {
  view.height = 390
  const menu = document.createElement('div')
  menu.className = 'v-menu__content'
  const row = menu.appendChild(document.createElement('button'))
  row.getBoundingClientRect = () => new DOMRect(0, 190, 200, 80)
  document.body.appendChild(menu)
  press(row, 'pointerdown')
  const el = await show()
  expect(root.classList.contains('has-notice')).toBe(false)
  const y = parseFloat(el.style.top)
  const end = y + parseFloat(el.style.height)
  expect(end <= 182 || (y >= 278 && end <= 382)).toBe(true)
  press(row, 'pointerup')
  vi.advanceTimersByTime(600)
  expect(root.classList.contains('has-notice')).toBe(true)
})

it('starts a new result at the beginning after reading a long one', async () => {
  const el = await show()
  const text = el.querySelector<HTMLElement>('.stop-notice__text')!
  text.scrollTop = 90
  stopState.phase = 'sending'
  await wrapper.vm.$nextTick()
  expect(text.scrollTop).toBe(0)
})

it('lets a pinned layer finish measuring before using the edge and releases it on dismissal', async () => {
  await show()
  const panel = document.createElement('div')
  panel.setAttribute('data-pinned', '')
  document.body.appendChild(panel)
  expect(panel.hasAttribute('data-notice-layer')).toBe(false)
  await wrapper.vm.$nextTick()
  expect(panel.hasAttribute('data-notice-layer')).toBe(true)
  stopState.phase = 'idle'
  await wrapper.vm.$nextTick()
  expect(panel.hasAttribute('data-notice-layer')).toBe(false)
})
