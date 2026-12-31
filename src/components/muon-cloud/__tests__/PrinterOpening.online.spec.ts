import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createLocalVue, shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import Vuetify from 'vuetify'

import { holdStopKey } from '@/services/muon-setup/stop-key'
import { resumeAfterSetup } from '@/services/muon-setup/connection'
import PrinterOpening from '../PrinterOpening.vue'
import { activationState } from '@/services/muon-cloud/activate'
import { cloudState } from '@/services/muon-cloud/state'

const openPrinterAt = vi.fn(() => Promise.resolve())
vi.mock('@/services/printer-pages', () => ({
  openPrinterAt: (...a: unknown[]) => openPrinterAt(...(a as [])),
  printerPagesState: { missing: null },
  nameOnPage: (slug: string) => slug,
  printerOnPage: () => ({ kind: 'cloud', printerId: 'p1' }),
  resolveSlug: () => ({ kind: 'cloud', printerId: 'p1' })
}))
vi.mock('@/services/muon-ble/pairing', () => ({ startPairing: vi.fn() }))

Vue.use(Vuetify)
const localVue = createLocalVue()

const printer = (online: boolean) => ({ id: 'p1', name: 'Boxwood', model: 'M1', state: online ? 'ready' : 'offline', online, last_seen: 0 })

describe('PrinterOpening: the printer comes online (KAN-3783)', () => {
  beforeEach(() => {
    openPrinterAt.mockClear()
    cloudState.printers = [printer(false)] as never
    cloudState.status = {}
    activationState.switching = null
    activationState.pairing = null
    activationState.error = 'Printer is offline'
  })

  it.each(['online', 'offline', 'left'])('KAN-15312: recheck presence after set-up closes, printer %s', async state => {
    const wrapper = shallowMount(PrinterOpening, { localVue, vuetify: new Vuetify(), propsData: { slug: 'boxwood-367a' } })
    const close = holdStopKey({ active: true, overPage: true, stop: vi.fn() })
    try {
      cloudState.printers = [printer(true)] as never
      await Vue.nextTick()
      expect(openPrinterAt).not.toHaveBeenCalled()
      if (state === 'left') wrapper.destroy()
      if (state === 'offline') cloudState.printers = [printer(false)] as never
      await Vue.nextTick()
    } finally {
      close()
    }
    await resumeAfterSetup(() => false)
    await resumeAfterSetup(() => false)
    expect(openPrinterAt).toHaveBeenCalledTimes(state === 'online' ? 1 : 0)
    wrapper.destroy()
  })

  it('opens it again when the list says online, once', async () => {
    shallowMount(PrinterOpening, { localVue, vuetify: new Vuetify(), propsData: { slug: 'boxwood-367a' } })
    cloudState.printers = [printer(true)] as never
    await Vue.nextTick()
    await Vue.nextTick()
    expect(openPrinterAt).toHaveBeenCalledTimes(1)
    // By itself: not a click.
    expect(openPrinterAt).toHaveBeenCalledWith('boxwood-367a')
  })

  it('does not retry while it stays offline, or when there is no error', async () => {
    shallowMount(PrinterOpening, { localVue, vuetify: new Vuetify(), propsData: { slug: 'boxwood-367a' } })
    cloudState.printers = [printer(false)] as never
    await Vue.nextTick()
    expect(openPrinterAt).not.toHaveBeenCalled()
    activationState.error = null
    cloudState.printers = [printer(true)] as never
    await Vue.nextTick()
    expect(openPrinterAt).not.toHaveBeenCalled()
  })
})

describe('PrinterOpening: Try again (KAN-5972)', () => {
  it('clears the error and opens the printer again, every time it is pressed', () => {
    openPrinterAt.mockClear()
    cloudState.printers = [] as never
    activationState.switching = null
    activationState.error = "Couldn't connect to Sloe over Bluetooth."
    const wrapper = shallowMount(PrinterOpening, { localVue, vuetify: new Vuetify(), propsData: { slug: 'sloe-1a2b' } })
    ;(wrapper.vm as unknown as { retry: () => void }).retry()
    expect(activationState.error).toBeNull()
    // Pressed by the person, so a printer that only opens on a click may open (KAN-12442).
    expect(openPrinterAt).toHaveBeenCalledWith('sloe-1a2b', true)
    activationState.error = 'Still no answer.'
    ;(wrapper.vm as unknown as { retry: () => void }).retry()
    expect(openPrinterAt).toHaveBeenCalledTimes(2)
  })
})
