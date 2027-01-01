import { noteStopPressed } from '@/services/print-start/interrupt'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Vue, { nextTick } from 'vue'
import PrinterSwitchButton from '../PrinterSwitchButton.vue'
import PrinterThumb from '@/components/ui/PrinterThumb.vue'
import { setPageWaitsSource } from '@/router/printerSlugSource'
import { printerPagesState } from '@/services/printer-pages'

// Printer Hazel is open and printing; the page may be printer Oak's (KAN-13817).
const stop = vi.hoisted(() => ({ name: 'Oak' }))
vi.mock('@/services/control/emergency-stop', async original => ({
  ...(await original<object>()),
  openPrinter: () => ({ id: null, apiUrl: '', name: stop.name, store: null })
}))

// The real one makes $route read-only for every component.
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))

type Route = { name: string, path: string, params: { printer: string }, meta: object }
const at = (printer: string): Route => ({ name: 'Overview', path: `/${printer}`, params: { printer }, meta: {} })

const store = () => ({
  state: { config: { apiUrl: 'http://hazel.local' }, printer: { printer: { fan_modes: { mode: 'quiet' }, m1_machine: {} } } },
  getters: {
    'config/getDisplayName': 'Hazel',
    'printer/getTimeEstimates': { eta: Date.now() + 3600000 }
  }
})

function button (phone: boolean, route: Route) {
  // Pages other than Hazel's wait for their printer, as printer-pages answers.
  setPageWaitsSource(r => r?.params?.printer === 'hazel' ? null : 'Oak')
  const current = Vue.observable({ ...route })
  const w = shallowMount(PrinterSwitchButton, {
    propsData: { phone },
    computed: {
      socketConnected: () => true,
      printerPrinting: () => true,
      printerPaused: () => false,
      nameWaiting: () => false,
      shownName: () => 'Hazel',
      statusText: () => 'Printing · 40%',
      statusTone: () => 'active'
    },
    mocks: { $store: store(), $route: current },
    stubs: {
      'v-menu': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' },
      'v-bottom-sheet': { template: '<div><slot /></div>' }
    }
  })
  return { w, go: async (next: Route) => { Object.assign(current, next); await nextTick() } }
}

const said = (w: ReturnType<typeof button>['w']) => ({
  name: w.find('.printer-switch__name').text(),
  status: w.find('.printer-switch__status-text').text(),
  tone: w.find('.printer-switch__status').classes()
})

afterEach(() => {
  setPageWaitsSource(() => null)
  printerPagesState.notOpened = null
  printerPagesState.missing = null
})

describe.each([false, true])('the printer button (phone %s)', phone => {
  it('closes the picker before a System question', async () => {
    const { w } = button(phone, at('hazel'))
    await w.setData({ open: true })
    window.dispatchEvent(new Event('system-question-opening'))
    expect(w.vm.$data.open).toBe(false)
    w.destroy()
  })

  it('closes the switcher after any local stop and stops listening on teardown', async () => {
    const { w } = button(phone, at('hazel'))
    await w.setData({ open: true })
    noteStopPressed()
    expect(w.vm.$data.open).toBe(true)
    await Promise.resolve()
    expect(w.vm.$data.open).toBe(false)
    w.destroy()
    w.vm.$data.open = true
    noteStopPressed()
    expect(w.vm.$data.open).toBe(true)
    await Promise.resolve()
    expect(w.vm.$data.open).toBe(true)
  })

  it('shows the open printer on its own page', () => {
    const { w } = button(phone, at('hazel'))
    expect(said(w).name).toBe('Hazel')
    expect(said(w).status).toContain('Printing · 40%')
    expect(said(w).status).toContain('left')
    expect(said(w).tone).toContain('printer-switch__status--active')
  })

  it("shows the page's printer, and nothing of the open one's print, on another printer's page", () => {
    printerPagesState.missing = 'oak'
    const { w } = button(phone, at('oak'))
    expect(said(w)).toMatchObject({ name: 'Oak', status: 'Not connected' })
    expect(said(w).tone).toContain('printer-switch__status--off')
    expect(w.findComponent(PrinterThumb).props('state')).toBe('offline')
  })

  it("says the page's printer is being opened", () => {
    const { w } = button(phone, at('oak'))
    expect(said(w)).toMatchObject({ name: 'Oak', status: 'Opening…' })
  })

  it('follows the page at once', async () => {
    const { w, go } = button(phone, at('hazel'))
    await go(at('oak'))
    expect(said(w).name).toBe('Oak')
    await go(at('hazel'))
    expect(said(w).name).toBe('Hazel')
  })
})
