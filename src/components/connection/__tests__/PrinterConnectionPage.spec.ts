import { mount } from '@vue/test-utils'
import Vue from 'vue'
import VueRouter from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PrinterConnectionPage from '../PrinterConnectionPage.vue'
import PrinterConnection from '@/views/PrinterConnection.vue'
import { connectionSourceFor, provideConnectionSource } from '../connection-source'
import { FRAME_STATES } from './states'

Vue.use(VueRouter)
const tid = (id: string) => `[data-tid="${id}"]`

describe('PrinterConnectionPage', () => {
  it('says how Control reaches the printer, with the rows as the card menu has them', () => {
    const w = mount(PrinterConnectionPage, { propsData: { name: 'Workshop M1', facts: FRAME_STATES['2.16a'].facts }, router: new VueRouter() })
    expect(w.get(tid('connection-crumbs')).text().replace(/\s+/g, ' ')).toBe('Settings › Printers › Workshop M1 ›')
    expect(w.text()).toContain('How Muon3D Print reaches Workshop M1')
    expect(w.text()).toContain('Pick how Muon3D Print connects. Connect tries one way now without changing your pick.')
    expect(w.get(tid('connection-row-auto')).text()).toContain('Automatic')
    expect(w.get(tid('connection-row-auto')).text()).toContain('Recommended')
    expect(w.get(tid('connection-badge-lan')).text()).toBe('Active')
    expect(w.get(tid('connection-action-cloud')).text()).toBe('Connect')
  })

  it('passes presses up and waits politely with no facts', async () => {
    const w = mount(PrinterConnectionPage, { propsData: { name: 'Workshop M1', facts: FRAME_STATES['2.16a'].facts }, router: new VueRouter() })
    await w.get(tid('connection-action-ble')).trigger('click')
    expect(w.emitted('action')![0]).toEqual([{ route: 'ble', kind: 'connect' }])
    await w.setProps({ facts: null })
    expect(w.find(tid('connection-submenu')).exists()).toBe(false)
    expect(w.get(tid('connection-page-wait')).text()).toContain('Workshop M1')
  })
})

describe('the Connection route view', () => {
  afterEach(() => { provideConnectionSource(null) })

  const mountView = (slug = 'workshop-m1') => {
    const router = new VueRouter({ routes: [{ path: '/:printer/connection', component: PrinterConnection }] })
    router.push(`/${slug}/connection`, () => undefined, () => undefined)
    return mount(PrinterConnection, { router, mocks: {} })
  }

  it('reads the printer from the connection source, and tells it what was pressed', async () => {
    const onAction = vi.fn()
    const onPrefer = vi.fn()
    const sourceFor = vi.fn((slug: string) => ({ name: 'Workshop M1', facts: FRAME_STATES['2.16a'].facts, onAction, onPrefer, slug }))
    provideConnectionSource(sourceFor)
    const w = mountView()
    await w.vm.$nextTick()
    expect(sourceFor).toHaveBeenCalledWith('workshop-m1')
    expect(w.text()).toContain('How Muon3D Print reaches Workshop M1')
    await w.get(tid('connection-action-cloud')).trigger('click')
    await w.get(tid('connection-prefer-ble')).trigger('click')
    expect(onAction).toHaveBeenCalledWith('cloud', 'connect')
    expect(onPrefer).toHaveBeenCalledWith('ble')
  })

  it('has nothing to show until a source is provided', async () => {
    expect(connectionSourceFor('workshop-m1')).toBeNull()
    const w = mountView()
    await w.vm.$nextTick()
    expect(w.get(tid('connection-page-wait')).text()).toContain('this printer')
  })
})
