import Vue, { watch } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { cloudState } from '@/services/muon-cloud/state'
import { cloudUnreachable, noteCloudReached, noteCloudUnreachable } from '@/services/muon-cloud/outage'
import { stopMarks, stopState } from '@/services/control/emergency-stop'
import { running } from '@/services/control/stop-running'
import { countedSend } from '@/services/print-many/sends-running'
import list from '@/services/suite/muon-products.json'
import SuiteSelector from '../SuiteSelector.vue'

vi.mock('@/services/muon-cloud/state', async () => {
  const V = (await import('vue')).default
  return { cloudState: V.observable({ account: null }) }
})

const radio = vi.hoisted(() => ({ link: null as null | { up: boolean } }))
vi.mock('@/services/muon-ble/link', async () => {
  const V = (await import('vue')).default
  const link = V.observable({ up: false })
  radio.link = link
  return { anyBluetoothLink: () => link.up }
})

function signIn (staff_role: unknown) {
  cloudState.account = { id: 'a', staff_role } as typeof cloudState.account
}

function selector (path = '/', uploads: Array<{ complete: boolean, cancelled: boolean }> = [], hosted = true) {
  const push = vi.fn().mockResolvedValue(undefined)
  const route = Vue.observable({ path, name: '', fullPath: path })
  const getters = { 'config/getHostConfig': { hosted } }
  const wrapper = mount(SuiteSelector, {
    attachTo: document.body,
    mocks: { $route: route, $router: { push }, $store: { getters, state: { files: { uploads } } } },
    stubs: {
      FrameIcon: { props: ['name'], template: '<svg :data-icon="name" />' },
      SuiteQrCode: { props: ['value'], template: '<canvas :data-value="value" />' }
    }
  })
  const trigger = wrapper.find('[data-tid="suite-selector"]')
  const row = (id: string) => wrapper.find(`[data-tid="suite-item-${id}"]`)
  const key = (key: string) => wrapper.find('[role="menu"]').trigger('keydown', { key })
  const qr = () => wrapper.find('[data-tid="suite-app-qr"] canvas')
  return { wrapper, push, trigger, row, key, qr, route }
}

// Also exercise a deployment where the phone app has no address.
vi.mock('@/services/suite/muon-products.json', async importOriginal => {
  const real = (await importOriginal<{ default: { products: Array<{ id: string, address: string | null }> } }>()).default
  const products = real.products.map(p => p.id === 'app' ? { ...p, get address () { return state.app ? 'https://muon3d.com/app' : null } } : p)
  return { default: { ...real, products } }
})
const state = vi.hoisted(() => ({ app: true }))

/** Sends a test has begun: ended after it, or the page's count of them would reach into the next test. */
const sends: Array<() => void> = []

afterEach(async () => {
  for (const end of sends.splice(0)) end()
  await new Promise(resolve => setTimeout(resolve, 0))
  cloudState.account = null
  stopState.phase = 'idle'
  running.clear()
  Vue.delete(stopMarks.failed, 'card')
  radio.link!.up = false
})

describe('SuiteSelector', () => {
  const internet = 'These need the internet.'

  it('closes the product menu before a System question', async () => {
    const { wrapper, trigger } = selector()
    try {
      await trigger.trigger('click')
      expect(trigger.attributes('aria-expanded')).toBe('true')
      window.dispatchEvent(new Event('system-question-opening'))
      expect(trigger.attributes('aria-expanded')).toBe('false')
    } finally {
      wrapper.destroy()
    }
  })

  it('shows a single offline line only in the printer menu and keeps Discover separate through recovery', async () => {
    const { wrapper, trigger, row, key, push } = selector('/printer', [], false)
    try {
      window.dispatchEvent(new Event('offline'))
      await trigger.trigger('click')
      expect(wrapper.get('[role=menu]').findAll('.mh-note').wrappers.map(w => w.text())).toEqual([internet])
      expect(wrapper.text()).not.toMatch(/error/i)
      await key('ArrowDown')
      window.dispatchEvent(new Event('online'))
      await Vue.nextTick()
      expect(wrapper.text()).not.toContain(internet)
      expect(document.activeElement).toBe(row('discover').element)
      window.dispatchEvent(new Event('offline'))
      await Vue.nextTick()
      expect(wrapper.get('[role=menu]').text()).toContain(internet)
      const discover = row('discover')
      discover.element.addEventListener('click', e => e.preventDefault(), { once: true })
      await discover.trigger('click')
      expect(discover.attributes('target')).toBe('_blank')
      expect(push).not.toHaveBeenCalled()
      expect(wrapper.text()).not.toContain(internet)
    } finally {
      wrapper.destroy()
      window.dispatchEvent(new Event('online'))
    }
  })

  it('updates the open printer menu on a missed cloud answer, an answer and expiry', async () => {
    vi.useFakeTimers()
    const { wrapper, trigger } = selector('/', [], false)
    try {
      await trigger.trigger('click')
      expect(wrapper.text()).not.toContain(internet)
      noteCloudUnreachable()
      await Vue.nextTick()
      expect(wrapper.get('[role=menu]').text()).toContain(internet)
      noteCloudReached()
      await Vue.nextTick()
      expect(wrapper.text()).not.toContain(internet)
      noteCloudUnreachable()
      await Vue.nextTick()
      expect(wrapper.text()).toContain(internet)
      vi.advanceTimersByTime(60_000)
      await Vue.nextTick()
      expect(wrapper.text()).not.toContain(internet)
    } finally {
      wrapper.destroy()
      noteCloudReached()
      vi.useRealTimers()
    }
  })

  it('leaves hosted Control unchanged even offline with no cloud answer', async () => {
    const { wrapper, trigger, row } = selector()
    // Existing connection banners read this on demand. Menu updates must not wake them.
    const changed = vi.fn()
    const unwatch = watch(cloudUnreachable, changed)
    try {
      window.dispatchEvent(new Event('offline'))
      noteCloudUnreachable()
      await trigger.trigger('click')
      expect(wrapper.text()).not.toContain(internet)
      expect(row('discover').attributes('target')).toBeUndefined()
      expect(changed).not.toHaveBeenCalled()
    } finally {
      unwatch()
      wrapper.destroy()
      noteCloudReached()
      window.dispatchEvent(new Event('online'))
    }
  })

  it('keeps printer-served Control open for every product and staff link even when idle', async () => {
    const { wrapper, trigger, row, push } = selector('/printer/slice', [], false)
    await trigger.trigger('click')
    expect(row('discover').attributes('target')).toBe('_blank')
    signIn('admin')
    await Vue.nextTick()
    for (const id of ['discover', 'design', 'slicer', 'store', 'fleet', 'admin', 'observability']) {
      const link = row(id)
      expect(link.element.tagName, id).toBe('A')
      expect(link.attributes(), id).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' })
      expect(link.attributes('aria-label'), id).toMatch(/opens in a new tab$/)
    }
    expect(row('control').attributes('aria-current')).toBe('page')
    await row('control').trigger('click')
    expect(push).toHaveBeenCalledWith('/')
    wrapper.destroy()
  })

  it('offers Discover and Slicer as native links reachable by keyboard even within Slice', async () => {
    const { wrapper, trigger, row, key, push } = selector('/slice')
    await trigger.trigger('click')
    expect(row('control').attributes('aria-current')).toBe('page')
    expect(row('slicer').attributes('aria-current')).toBeUndefined()
    expect(row('slicer').element.tagName).toBe('A')
    expect(row('slicer').attributes('href')).toBe(list.products.find(p => p.id === 'slicer')!.address)
    expect(row('slicer').attributes('target')).toBeUndefined()
    expect(document.activeElement).toBe(row('control').element)
    await key('ArrowDown')
    const discover = row('discover')
    expect(document.activeElement).toBe(discover.element)
    expect(discover.attributes()).toMatchObject({ href: 'https://library.muon3d.com/discover', 'aria-label': 'Discover Models to print' })
    expect(discover.attributes('target')).toBeUndefined()
    await key('ArrowDown')
    expect(document.activeElement).toBe(row('design').element)
    await key('ArrowDown')
    expect(document.activeElement).toBe(row('slicer').element)
    expect(push).not.toHaveBeenCalled()
    await key('Escape')
    expect(document.activeElement).toBe(trigger.element)
    wrapper.destroy()
  })

  it.each([['/', 'Control'], ['/slice', 'Control']])('at %s the bar names the product the menu ticks: %s', async (path, name) => {
    const { wrapper, trigger, row } = selector(path)
    // Two words, not "MUON3DControl": the button's name has to hold the words people see.
    const seen = trigger.text().replace(/\s+/g, ' ')
    expect(seen).toBe(`MUON3D ${name}`)
    expect(trigger.attributes('aria-label')).toBe(`Muon3D ${name}: switch product`)
    expect(trigger.attributes('aria-label')!.toLowerCase()).toContain(seen.toLowerCase())
    await trigger.trigger('click')
    expect(row(name.toLowerCase()).attributes('aria-current')).toBe('page')
    wrapper.destroy()
  })

  it('closes the menu on navigation to either Slice route and keeps Control current', async () => {
    const { wrapper, route, row } = selector()
    const button = () => wrapper.get('[data-tid=suite-selector]')
    for (const [name, path] of [['Slice', '/printer/slice'], ['Slice (no printer)', '/slice']]) {
      await button().trigger('click')
      Object.assign(route, { name, path, fullPath: path })
      await Vue.nextTick()
      expect(wrapper.find('[role=menu]').exists()).toBe(false)
      expect(button().attributes('aria-label')).toBe('Muon3D Control: switch product')
      await button().trigger('click')
      expect(row('control').attributes('aria-current')).toBe('page')
      await button().trigger('click')
    }
    wrapper.destroy()
  })

  it('follows Slicer without pushing a route, and Control returns to All printers locally', async () => {
    const { wrapper, trigger, row, push } = selector('/printer/slice')
    await trigger.trigger('click')
    const slicer = row('slicer')
    slicer.element.addEventListener('click', e => e.preventDefault(), { once: true })
    await slicer.trigger('click')
    expect(push).not.toHaveBeenCalled()
    await trigger.trigger('click')
    await row('control').trigger('click')
    expect(push).toHaveBeenCalledWith('/')
    wrapper.destroy()
  })

  it('names each row by all the words it shows, in their order, and only then by the new tab', async () => {
    signIn('admin')
    const { wrapper, trigger } = selector()
    await trigger.trigger('click')
    const rows = () => wrapper.findAll('[role="menuitem"]').wrappers
    const seen = (row: ReturnType<typeof rows>[number]) => row.text().replace(/\s+/g, ' ')
    expect(rows().map(seen)).toContain('Discover Models to print')
    expect(rows().map(row => row.attributes('aria-label'))).toEqual(rows().map(seen))
    // Said once: the explanation is in the name, so it is no description as well.
    expect(wrapper.find('[role="menu"] [aria-describedby]').exists()).toBe(false)

    radio.link!.up = true
    await Vue.nextTick()
    const away = rows().filter(row => row.attributes('target') === '_blank')
    expect(away).not.toHaveLength(0)
    for (const row of away) {
      expect(row.attributes('aria-label')).toBe(`${seen(row)}, opens in a new tab`)
      // The arrow is a drawing, not a character among the words.
      expect(row.find('[data-icon="external"]').exists()).toBe(true)
    }
    wrapper.destroy()
  })

  it('opens a new tab, and says why, while leaving would lose an upload, a Bluetooth connection or an unconfirmed stop', async () => {
    const newTab = { target: '_blank', rel: 'noopener', 'aria-label': 'Discover Models to print, opens in a new tab' }
    const busy = selector('/', [{ complete: false, cancelled: false }])
    await busy.trigger.trigger('click')
    expect(busy.row('discover').attributes()).toMatchObject(newTab)
    expect(busy.row('slicer').attributes()).toMatchObject({
      href: 'https://slicer.muon3d.com/',
      target: '_blank',
      rel: 'noopener',
      'aria-label': 'Slicer Prepare a model for the M1, opens in a new tab'
    })
    expect(busy.wrapper.find('[data-tid="suite-menu-note"]').text()).toBe('Opens in a new tab, so the upload carries on.')
    busy.wrapper.destroy()

    const { wrapper, trigger, row } = selector('/', [{ complete: true, cancelled: false }, { complete: false, cancelled: true }])
    await trigger.trigger('click')
    const note = () => wrapper.find('[data-tid="suite-menu-note"]')
    expect(row('discover').attributes('target')).toBeUndefined()
    expect(note().exists()).toBe(false)
    // It changes under an open menu too.
    radio.link!.up = true
    await Vue.nextTick()
    expect(row('discover').attributes()).toMatchObject(newTab)
    expect(note().text()).toContain('Bluetooth')
    for (const phase of ['sending', 'failed'] as const) {
      stopState.phase = phase
      await Vue.nextTick()
      expect(row('discover').attributes(), phase).toMatchObject(newTab)
      // The stop comes first, whatever else is under way.
      expect(note().text(), phase).toContain('emergency stop')
    }
    stopState.phase = 'idle'
    radio.link!.up = false
    await Vue.nextTick()
    expect(row('discover').attributes('target')).toBeUndefined()
    wrapper.destroy()
  })

  // KAN-13411: asked at the click. The notice speaks of the last press alone, and the menu may have been drawn earlier.
  it.each([
    ['one stop still runs though the last press says stopped', () => { running.add({}); stopState.phase = 'stopped' }],
    ['a card says NOT stopped after its notice was closed', () => { Vue.set(stopMarks.failed, 'card', {}) }],
    ['a stop starts after the menu was drawn', () => { running.add({}) }],
    ['a send to printers is under way', () => { countedSend(() => new Promise<void>(resolve => { sends.push(resolve) })) }]
  ])('opens a new tab at the click when %s', async (_, begin) => {
    const { wrapper, trigger, row } = selector()
    await trigger.trigger('click')
    const link = row('discover').element
    expect(link.getAttribute('target')).toBeNull()
    begin()
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener')
    wrapper.destroy()
  })

  it('leaves no way to follow a row without a click: it cannot be dragged to another place', async () => {
    const { wrapper, trigger, row } = selector()
    await trigger.trigger('click')
    expect(row('discover').attributes('draggable')).toBe('false')
    wrapper.destroy()
  })

  it('follows the link in this tab at a click with nothing to lose', async () => {
    const { wrapper, trigger, row } = selector()
    await trigger.trigger('click')
    const link = row('discover').element
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(link.getAttribute('target')).toBeNull()
    wrapper.destroy()
  })

  it('shows the phone link QR on hover or keyboard focus until both leave', async () => {
    const { wrapper, trigger, row, key, qr } = selector()
    await trigger.trigger('click')
    const app = row('app')
    expect(app.text()).toContain('Phone app')
    expect(qr().exists()).toBe(false)
    await app.trigger('mouseenter')
    expect(qr().attributes('data-value')).toBe('https://muon3d.com/app')
    await app.trigger('mouseleave')
    expect(qr().exists()).toBe(false)
    await key('End')
    await key('ArrowUp')
    expect(document.activeElement).toBe(app.element)
    expect(qr().attributes('data-value')).toBe('https://muon3d.com/app')
    await app.trigger('mouseenter')
    await app.trigger('mouseleave')
    expect(qr().exists()).toBe(true)
    await key('Home')
    expect(qr().exists()).toBe(false)
    // A click keeps it up: the menu stays, and nothing navigates away.
    await app.trigger('click')
    expect(qr().attributes('data-value')).toBe('https://muon3d.com/app')
    expect(app.attributes('href')).toBeUndefined()
    wrapper.destroy()
  })

  it('follows the current staff permissions as accounts change, and hides what has no address', async () => {
    state.app = false
    const { wrapper, trigger, row, key, push } = selector()
    await trigger.trigger('click')
    const ids = () => wrapper.findAll('[role="menuitem"]').wrappers.map(w => w.element.getAttribute('data-tid')?.slice('suite-item-'.length))
    const regular = ['control', 'discover', 'design', 'slicer', 'store']
    expect(ids()).toEqual(regular)
    signIn('admin')
    await Vue.nextTick()
    expect(ids()).toEqual([...regular, 'fleet', 'admin', 'observability'])
    expect(row('fleet').attributes()).toMatchObject({ href: 'https://fleet.muon3d.com/', 'aria-label': 'Fleet Printers, releases and approvals' })
    expect(row('fleet').attributes('target')).toBeUndefined()
    signIn('moderator')
    await Vue.nextTick()
    expect(ids()).toEqual([...regular, 'admin'])
    await key('a')
    expect(document.activeElement).toBe(row('admin').element)
    expect(row('admin').attributes()).toMatchObject({ href: 'https://admin.muon3d.com/today', 'aria-label': 'Admin People, reports and audit' })
    await row('admin').trigger('click')
    expect(push).not.toHaveBeenCalled()
    await trigger.trigger('click')
    for (const role of [undefined, null, 'owner', true, 'staff', { role: 'admin' }]) {
      signIn(role)
      await Vue.nextTick()
      expect(ids()).toEqual(regular)
    }
    wrapper.destroy()
    state.app = true
  })
})
