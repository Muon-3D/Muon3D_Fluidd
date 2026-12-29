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
  Object.assign(view, { height: 568, width: 320, offsetTop: 0 })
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

it('keeps the header and an unscrollable menu column clear and follows the visual viewport', async () => {
  document.querySelector('.printer-more')!.getBoundingClientRect = () => new DOMRect(248, 118, 44, 44)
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

it('uses the full content width above later rows, even scrolled behind the notice', async () => {
  const el = await show()
  expect([el.style.left, el.style.width]).toEqual(['12px', '296px'])
  vi.stubGlobal('scrollY', 300)
  document.querySelector('.printer-more')!.getBoundingClientRect = () => new DOMRect(248, 118, 44, 44)
  resize()
  expect([el.style.left, el.style.width]).toEqual(['12px', '296px'])
})

it('shortens the notice before narrowing it for a first row', async () => {
  document.querySelector('.printer-more')!.getBoundingClientRect = () => new DOMRect(248, 200, 44, 44)
  const el = await show()
  expect([el.style.width, el.style.height]).toEqual(['296px', '116px'])
})

// The offending menu and neighbour boxes from the two pointer types in Chrome.
it.each([
  [320, 568, 240, 28, 236, 34, 275, 78, 319],
  [390, 844, 240, 70, 306, 34, 278, 78, 322],
  [1280, 420, 196, 348, 564, 402, 167, 422, 207],
  [1280, 420, 196, 348, 564, 402, 163, 446, 207],
  [1440, 900, 248, 318, 503, 402, 571, 446, 615],
  [1440, 900, 248, 1055, 1315, 1311, 318, 1355, 362]
])('fits the menu below the notice and clear of neighbouring dots at %ix%i (edge %i, left %i, right %i, neighbour %i,%i)', async (width, height, edge, left, right, x, y, end, base) => {
  Object.assign(view, { width, height })
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
  bottom = edge
  await show()
  const dots = document.querySelector('.printer-more')!
  dots.getBoundingClientRect = () => new DOMRect(x, y, end - x, base - y)
  press(dots, 'pointerdown')
  press(dots, 'pointerup')
  const menu = document.createElement('div')
  if (left === 1055) menu.className = 'v-menu__content menu-with-stop menuable__content__active'
  else menu.setAttribute('data-pinned', '')
  menu.getBoundingClientRect = () => new DOMRect(left, edge + 8, right - left, 300)
  document.body.appendChild(menu)
  await wrapper.vm.$nextTick()
  const place = () => ['--layer-top', '--layer-room'].map(key => parseFloat(menu.style.getPropertyValue(key)))
  const [top, room] = place()
  expect(top).toBeGreaterThanOrEqual(edge + 8)
  expect(room).toBeGreaterThanOrEqual(96)
  expect(top + room).toBeLessThanOrEqual(height)
  expect(top >= base + 8 || top + room <= y - 8).toBe(true)
  vi.advanceTimersByTime(600)
  expect(place()).toEqual([top, room])
  stopState.phase = 'idle'
  await wrapper.vm.$nextTick()
  expect(menu.style.getPropertyValue('--layer-room')).toBe('')
})

it('moves beside the dots in a short view and leaves the original pin intact', async () => {
  view.height = 330
  bottom = 172
  const menu = document.body.appendChild(document.createElement('div'))
  menu.setAttribute('data-pinned', '')
  menu.style.setProperty('--pin-left', '28px')
  menu.getBoundingClientRect = () => new DOMRect(28, 72, 208, 240)
  document.querySelector('.printer-more')!.getBoundingClientRect = () => new DOMRect(34, 225, 44, 44)
  await show()
  expect(parseFloat(menu.style.getPropertyValue('--layer-room'))).toBeGreaterThanOrEqual(96)
  expect(28 + parseFloat(menu.style.translate)).toBeGreaterThanOrEqual(86)
  stopState.phase = 'idle'
  await wrapper.vm.$nextTick()
  expect(menu.style.translate).toBe('')
  expect(menu.style.getPropertyValue('--pin-left')).toBe('28px')
})

function search () {
  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.className = 'v-dialog__content'
  const button = (top: number) => {
    const el = dialog.appendChild(document.createElement('button'))
    el.getBoundingClientRect = () => new DOMRect(10, top, 300, 44)
    return el
  }
  const close = button(76)
  close.className = 'command-bar__close'
  const stop = button(146)
  stop.dataset.tid = 'command-estop'
  return { close, stop, ordinary: button(218) }
}

function touch (el: Element, type: string, identifier = 1) {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { changedTouches: [{ identifier, target: el }] })
  el.dispatchEvent(event)
  return event.defaultPrevented
}

it.each(['ordinary', 'close'] as const)('cancels the old %s touch at lift, leaving a second touch and the next tap alone', async key => {
  const { stop, [key]: button } = search()
  press(button, 'pointerdown')
  touch(button, 'touchstart')
  vi.advanceTimersByTime(500)
  await show()
  press(stop, 'pointerdown', 2)
  expect(touch(stop, 'touchstart', 2)).toBe(false)
  press(stop, 'pointerup', 2)
  expect(touch(stop, 'touchend', 2)).toBe(false)
  vi.advanceTimersByTime(599)
  press(button, 'pointerup')
  expect(touch(button, 'touchend')).toBe(true)
  touch(button, 'touchstart')
  expect(touch(button, 'touchend')).toBe(false)
})

it('drops only the touch on a covered page button, even if it leaves the page', async () => {
  const button = document.body.appendChild(document.createElement('button'))
  const safe = document.body.appendChild(document.createElement('button'))
  safe.getBoundingClientRect = () => new DOMRect(12, 400, 100, 40)
  touch(button, 'touchstart')
  touch(safe, 'touchstart', 2)
  await show()
  expect(touch(safe, 'touchend', 2)).toBe(false)
  button.remove()
  expect(touch(button, 'touchend')).toBe(true)
})

it('never consumes a stop landing or the lift of a cancelled or expired touch', async () => {
  const { stop, close, ordinary } = search()
  touch(stop, 'touchstart')
  touch(close, 'touchstart', 2)
  touch(ordinary, 'touchstart', 3)
  await show()
  expect(touch(stop, 'touchend')).toBe(false)
  touch(close, 'touchcancel', 2)
  expect(touch(close, 'touchend', 2)).toBe(false)
  vi.advanceTimersByTime(600)
  expect(touch(ordinary, 'touchend', 3)).toBe(false)
})

it.each([[310, 96], [292, 80]])('keeps Close and the stop clear at %i px, even where only an ordinary row can give way', async (height, expected) => {
  view.height = height
  const { ordinary } = search()
  press(ordinary, 'pointerdown')
  const el = await show()
  expect(parseFloat(el.style.top)).toBeGreaterThanOrEqual(198)
  expect(parseFloat(el.style.height)).toBe(expected)
  expect(parseFloat(el.style.top) + expected).toBeLessThanOrEqual(height - 8)
  expect(root.classList.contains('has-notice')).toBe(false)
})

it('uses a compact inset if no gap clears both Close and the stop', async () => {
  view.height = 270
  const { close } = search()
  press(close, 'pointerdown')
  const el = await show()
  expect(root.classList.contains('has-notice')).toBe(true)
  expect(el.style.height).toBe('80px')
})

function click (el: Element, pointerId: number, detail = 1) {
  const event = Object.assign(new MouseEvent('click', { bubbles: true, cancelable: true, detail }), { pointerId })
  el.dispatchEvent(event)
  return event.defaultPrevented
}

it('drops the displaced mouse click before outside-click handlers, without blocking keys or other pointers', async () => {
  const { close } = search()
  press(close, 'pointerdown')
  const notice = await show()
  press(close, 'pointerup')
  expect(click(close, 1, 0)).toBe(false)
  expect(click(close, 2)).toBe(false)
  expect(click(notice, 1)).toBe(true)
  expect(click(close, 1)).toBe(false)
})

it('does not dismiss search on a release outside a notice button that moves on resize', async () => {
  search()
  const notice = await show()
  const button = notice.querySelector('button.stop-notice__close')!
  press(button, 'pointerdown')
  view.height = 330
  resize()
  vi.advanceTimersByTime(610)
  press(document.body, 'pointerup')
  expect(click(document.body, 1)).toBe(true)
})

it('refits a temporary notice around the same held search when the keyboard rises', async () => {
  const { close } = search()
  press(close, 'pointerdown')
  const notice = await show()
  expect(parseFloat(notice.style.top)).toBeGreaterThan(300)
  view.height = 292
  view.dispatchEvent(new Event('resize'))
  expect(parseFloat(notice.style.top)).toBeGreaterThanOrEqual(198)
  expect(parseFloat(notice.style.top) + parseFloat(notice.style.height)).toBeLessThanOrEqual(284)
  expect(root.classList.contains('has-notice')).toBe(false)
})

it('keeps a dialog Close clear before allowing another row underneath', async () => {
  view.height = 310
  const { close, stop, ordinary } = search()
  close.className = ''
  close.setAttribute('aria-label', 'Close')
  close.getBoundingClientRect = () => new DOMRect(10, 240, 300, 44)
  stop.getBoundingClientRect = () => new DOMRect(10, 76, 300, 44)
  ordinary.getBoundingClientRect = () => new DOMRect(10, 150, 300, 44)
  press(ordinary, 'pointerdown')
  const notice = await show()
  const top = parseFloat(notice.style.top)
  expect(top).toBeGreaterThanOrEqual(128)
  expect(top + parseFloat(notice.style.height)).toBeLessThanOrEqual(232)
  expect(root.classList.contains('has-notice')).toBe(false)
})

it('leaves a stationary, uncovered menu button alone', async () => {
  const menu = document.body.appendChild(document.createElement('div'))
  menu.className = 'v-menu__content'
  const button = menu.appendChild(document.createElement('button'))
  button.getBoundingClientRect = () => new DOMRect(12, 340, 100, 40)
  touch(button, 'touchstart')
  await show()
  expect(touch(button, 'touchend')).toBe(false)
})

it('cancels a lift over retry from scrolled dots, never a new tap on the opener', async () => {
  vi.stubGlobal('scrollY', 300)
  const dots = document.querySelector('.printer-more')!
  dots.getBoundingClientRect = () => new DOMRect(180, 150, 44, 44)
  press(dots, 'pointerdown')
  touch(dots, 'touchstart')
  await show()
  press(dots, 'pointerup')
  expect(touch(dots, 'touchend')).toBe(true)
  vi.stubGlobal('scrollY', 0)
  dots.getBoundingClientRect = () => new DOMRect(180, 450, 44, 44)
  touch(dots, 'touchstart')
  expect(touch(dots, 'touchend')).toBe(false)
})
