import Vue from 'vue'
import VueRouter from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installSetupFirst, notePrinterNotYet, noteSetupState, notYet, notYetReason, printerIsReady, waitsForSetup } from '../waiting'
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
  it('starts by itself from the printer\'s own page, once, and leaves Not now alone', async () => {
    const router = await routerAt('/')
    installSetupFirst({ router, apiUrl: () => HERE, isItsPage: () => false, suffixAt: async () => '8A7F' })
    notePrinterNotYet(HERE, 'nobody_pressed_yet')
    await settled()
    expect(router.currentRoute.path).toBe('/printers/new/8a7f')
    await router.push('/')
    notePrinterNotYet(HERE, 'nobody_pressed_yet')
    await settled()
    expect(router.currentRoute.path).toBe('/')
  })

  it('also when the printer said it before the page was there', async () => {
    vi.resetModules()
    const early = await import('../waiting')
    early.notePrinterNotYet(HERE, 'nobody_pressed_yet')
    const router = await routerAt('/')
    early.installSetupFirst({ router, apiUrl: () => HERE, isItsPage: () => false, suffixAt: async () => '' })
    await settled()
    // It did not say who it is: the page that needs no name.
    expect(router.currentRoute.path).toBe('/setup')
  })

  it('takes the place of each of its pages, and of no other printer\'s', async () => {
    const router = await routerAt('/mallow-8a7f/jobs')
    installSetupFirst({ router, apiUrl: () => ANOTHER, isItsPage: slug => slug === 'mallow-8a7f', suffixAt: async () => '8a7f' })
    notePrinterNotYet(`${ANOTHER}/`, 'nobody_pressed_yet')
    await settled()
    expect(router.currentRoute.path).toBe('/printers/new/8a7f')
    await router.push('/mallow-8a7f/tune').catch(() => {})
    expect(router.currentRoute.path).toBe('/printers/new/8a7f')
    await router.push('/walnut-8987/tune')
    expect(router.currentRoute.path).toBe('/walnut-8987/tune')
    printerIsReady(ANOTHER)
    await router.push('/mallow-8a7f/tune')
    expect(router.currentRoute.path).toBe('/mallow-8a7f/tune')
  })

  it('is not taken for a printer Control is not on', async () => {
    const router = await routerAt('/walnut-8987')
    installSetupFirst({ router, apiUrl: () => HERE, isItsPage: () => true, suffixAt: async () => '8a7f' })
    notePrinterNotYet(ANOTHER, 'nobody_pressed_yet')
    await settled()
    expect(router.currentRoute.path).toBe('/walnut-8987')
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
