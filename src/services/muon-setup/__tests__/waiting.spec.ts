import { EID, OTHER_EID } from '@/services/muon-ble/__tests__/fakes'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import Vue from 'vue'
import VueRouter from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { holdsFirstPage, installSetupFirst, isNewPrinter, noteNormalAnswer, notePrinterNotYet, noteSetupState, notYet, notYetReason, printerIsReady, setupPage, waitsForSetup } from '../waiting'
import { NewPrinter, SETUP } from './new-printer'

Vue.use(VueRouter)

const HERE = window.location.origin
const ANOTHER = 'http://192.168.1.20'
const settled = () => new Promise(resolve => setTimeout(resolve, 0))

const page = { render: (h: Vue.CreateElement) => h('div') }
const routerAt = async (path: string) => {
  const router = new VueRouter({ mode: 'abstract', routes: [{ path: '/', component: page }, { path: '/setup', component: page }, { path: '/printers/new/:id', component: page }, { path: '/:printer/:page?', component: page }] })
  await router.replace(path).catch(() => {})
  new Vue({ router, render: h => h('div') }).$mount()
  return router
}

beforeEach(() => printerIsReady(notYet.apiUrl))

describe('what a new printer answers to anything but its set-up', () => {
  it('is known by its reason, over HTTP and over the WebSocket, and nothing else is', () => {
    const printer = new NewPrinter()
    const refused = printer.ask({ via: 'lan', method: 'GET', path: '/server/muon/dev_mode' })
    expect(refused.status).toBe(403)
    expect(notYetReason(refused.body)).toBe('nobody_pressed_yet')
    expect(notYetReason({ code: 403, message: '…', data: { reason: 'setup_not_finished' } })).toBe('setup_not_finished')
    printer.press()
    expect(notYetReason(printer.ask({ via: 'lan', method: 'POST', path: '/server/aux/wifi/connect' }).body)).toBe('setup_not_finished')
    expect(notYetReason({ error: { code: 403, message: 'muon_setup: not allowed from lan' } })).toBeNull()
    expect(notYetReason({ detail: { code: 'permission_restricted' } })).toBeNull()
    expect(notYetReason(null)).toBeNull()
  })
})

describe('the way to its set-up', () => {
  const brandNew = () => new NewPrinter().ask({ via: 'lan', method: 'GET', path: SETUP }).body
  const install = (router: VueRouter, printing = false, suffix = '8A7F') =>
    installSetupFirst({ router, apiUrl: () => HERE, printing: () => printing, suffixAt: async () => suffix })

  it('reads a refusal heard before the first page mounts and keeps the card after Back', async () => {
    const router = await routerAt('/')
    notePrinterNotYet(HERE, 'nobody_pressed_yet')
    installSetupFirst({ router, apiUrl: () => HERE, suffixAt: async () => '', stateAt: async () => brandNew() })
    await settled()
    expect(router.currentRoute.path).toMatch(/^\/printers\/new\//)
    await router.push('/')
    noteSetupState(HERE, brandNew())
    await settled()
    expect(router.currentRoute.path).toBe('/')
    expect(isNewPrinter(HERE)).toBe(true)
  })

  it('leaves a half-set-up printer its own page, also while nobody has pressed', async () => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    const router = await routerAt('/')
    install(router)
    notePrinterNotYet(HERE, 'nobody_pressed_yet')
    noteSetupState(HERE, printer.ask({ via: 'lan', method: 'GET', path: SETUP }).body)
    await settled()
    expect(holdsFirstPage(HERE)).toBe(false)
    expect(router.currentRoute.path).toBe('/')
  })

  it('takes the first page to the set-up step for a new printer, and keeps it', async () => {
    const router = await routerAt('/')
    install(router)
    noteSetupState(HERE, brandNew())
    expect(holdsFirstPage(HERE)).toBe(true)
    await settled()
    expect(router.currentRoute.path).toMatch(/^\/printers\/new\//)
  })

  // main.ts says "printing" for a print under way, a paused one and a heater that is on.
  it('leaves the first page alone while a print or a heater is on, whatever the set-up state says', async () => {
    const half = new NewPrinter()
    half.doc.state = 'complete'
    half.doc.steps.language.status = 'done'
    for (const said of [brandNew(), half.ask({ via: 'lan', method: 'GET', path: SETUP }).body]) {
      const router = await routerAt('/')
      install(router, true)
      noteSetupState(HERE, said)
      await settled()
      expect(router.currentRoute.path).toBe('/')
    }
  })

  it('does not take a return to the list for the first page', async () => {
    const router = await routerAt('/setup')
    install(router)
    await router.push('/')
    noteSetupState(HERE, brandNew())
    await settled()
    expect(router.currentRoute.path).toBe('/')
  })

  it('opens the first press step from the first page only', async () => {
    const printer = new NewPrinter()
    printer.doc.state = 'complete'
    printer.doc.steps.language.status = 'done'
    const router = await routerAt('/')
    install(router)
    noteSetupState(HERE, printer.ask({ via: 'lan', method: 'GET', path: SETUP }).body)
    await settled()
    expect(isNewPrinter(HERE)).toBe(false)
    expect(router.currentRoute.path).toMatch(/^\/printers\/new\//)
  })

  it('does not apply a late reply after a switch on a shared connection', async () => {
    const router = await routerAt('/')
    let active = EID
    installSetupFirst({ router, apiUrl: () => MANAGED_API_URL, idAt: () => active, suffixAt: async () => '', stateAt: async () => brandNew() })
    notePrinterNotYet(MANAGED_API_URL, 'setup_not_finished')
    active = OTHER_EID
    await settled()
    expect(isNewPrinter(MANAGED_API_URL, EID)).toBe(false)
  })

  it('gets the setup page from the printer display on a shared connection', () => {
    const state = brandNew()
    noteSetupState(MANAGED_API_URL, state, { id: EID })
    expect(setupPage()).toBe('/printers/new/' + state.printer.display.slice(-4).toLowerCase())
  })

  it('keeps a different printer’s answer and clears completion by full id across connections', async () => {
    const router = await routerAt('/')
    installSetupFirst({ router, apiUrl: () => MANAGED_API_URL, idAt: () => OTHER_EID, suffixAt: async () => '' })
    noteSetupState(MANAGED_API_URL, brandNew(), { id: EID })
    noteNormalAnswer(MANAGED_API_URL, '/server/files/list')
    expect(isNewPrinter(MANAGED_API_URL, EID)).toBe(true)
    const state = brandNew()
    state.state = 'complete'
    state.needs_press = false
    state.steps.language.status = 'done'
    noteSetupState(ANOTHER, state, { id: EID })
    expect(waitsForSetup(MANAGED_API_URL, EID)).toBe(false)
  })

  it('starts by itself from the first page on a new printer\'s own address, once, and Back leads back', async () => {
    const router = await routerAt('/')
    install(router)
    noteSetupState(HERE, brandNew())
    await settled()
    expect(router.currentRoute.path).toBe('/printers/new/8a7f')
    await router.push('/')
    noteSetupState(HERE, brandNew())
    await settled()
    expect(router.currentRoute.path).toBe('/')
  })

  it('takes nobody off a printer\'s page', async () => {
    const router = await routerAt('/mallow-8a7f/jobs')
    install(router)
    noteSetupState(HERE, brandNew())
    await settled()
    expect(router.currentRoute.path).toBe('/mallow-8a7f/jobs')
    expect(waitsForSetup(HERE)).toBe(true)
  })

  it('goes nowhere on a refusal alone, nor while a print is known', async () => {
    const router = await routerAt('/')
    install(router)
    notePrinterNotYet(HERE, 'nobody_pressed_yet')
    await settled()
    expect(router.currentRoute.path).toBe('/')
    printerIsReady(HERE)
    install(router, true)
    noteSetupState(HERE, brandNew())
    await settled()
    expect(router.currentRoute.path).toBe('/')
  })
})

describe('the fact that a printer is not set up', () => {
  const SHARED = 'https://managed.muon.invalid'

  it('is held for 30 seconds at most: older than that it is not known', () => {
    vi.useFakeTimers()
    notePrinterNotYet(ANOTHER, 'setup_not_finished')
    vi.advanceTimersByTime(29_000)
    expect(waitsForSetup(ANOTHER)).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(waitsForSetup(ANOTHER)).toBe(false)
    vi.useRealTimers()
  })

  it('belongs to the full id, never to an address several printers share', async () => {
    const { MANAGED_API_URL } = await import('@/services/muon-cloud/origin')
    notePrinterNotYet(MANAGED_API_URL, 'setup_not_finished')
    expect(waitsForSetup(MANAGED_API_URL)).toBe(false)
    notePrinterNotYet(MANAGED_API_URL, 'setup_not_finished', { id: 'aa'.repeat(32) })
    expect(waitsForSetup(MANAGED_API_URL, 'aa'.repeat(32))).toBe(true)
    expect(waitsForSetup(MANAGED_API_URL, 'bb'.repeat(32))).toBe(false)
    expect(waitsForSetup(SHARED, 'bb'.repeat(32))).toBe(false)
  })

  it('falls with a normal answer of that printer, not with what it always answers', () => {
    notePrinterNotYet(ANOTHER, 'setup_not_finished')
    noteNormalAnswer(ANOTHER, '/server/muon/identity')
    expect(waitsForSetup(ANOTHER)).toBe(true)
    noteNormalAnswer(ANOTHER, '/server/files/list')
    expect(waitsForSetup(ANOTHER)).toBe(false)
    expect(isNewPrinter(ANOTHER)).toBe(false)
  })
})

describe('its set-up state', () => {
  const state = (printer: NewPrinter) => printer.ask({ via: 'lan', method: 'GET', path: SETUP }).body

  it('holds until the set-up is through and the knob was pressed', () => {
    const printer = new NewPrinter()
    noteSetupState(HERE, state(printer))
    expect(waitsForSetup(HERE)).toBe(true)
    expect(notYet.reason).toBe('nobody_pressed_yet')
    printer.press()
    noteSetupState(HERE, state(printer))
    expect(notYet.reason).toBe('setup_not_finished')
    Object.assign(printer.doc, { state: 'complete', cursor: 'finish' })
    printer.doc.steps.language.status = 'done'
    noteSetupState(HERE, state(printer))
    expect(waitsForSetup(HERE)).toBe(false)
  })

  it('says nothing of a printer from before this rule, whose owner never finished its set-up', () => {
    const old = state(new NewPrinter())
    delete old.capabilities.app_setup
    noteSetupState(HERE, old)
    expect(waitsForSetup(HERE)).toBe(false)
  })
})
