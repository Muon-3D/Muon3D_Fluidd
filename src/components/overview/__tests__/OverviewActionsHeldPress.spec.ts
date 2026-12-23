import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ControlMixin from '@/mixins/control'
import OverviewActions from '@/components/overview/OverviewActions.vue'
import { panelStore, panelStubs, waits } from '@/components/control/__tests__/panel-fixture'
import { headStatus } from '@/services/control/safe-move'
import { clearHeld, isHeld } from '@/services/control/hand-queue'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn(), printerPrintPause: vi.fn(), printerPrintResume: vi.fn(), printerPrintCancel: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'hazel', isForeignSlug: () => false, isActiveSlug: () => true, knownPrinters: () => [] }))

const Panel = Vue.extend({ mixins: [ControlMixin], template: '<div />' })
const open = (component: any, store: ReturnType<typeof panelStore>) => mount(component, {
  mocks: { $store: store, $waits: waits, $confirm: vi.fn().mockResolvedValue(true), $route: { params: {}, path: '/' } },
  stubs: { ...panelStubs, RouterLink: true, FrameIcon: true, VIcon: true }
})

/** A jog pressed on Control too early to send, then Overview opened: only the header is left to make the press. */
describe('a press waiting on Control, with Overview opened meanwhile', () => {
  beforeEach(() => { vi.useFakeTimers(); socket.printerGcodeScript.mockClear(); headStatus.fresh = false })
  afterEach(() => { clearHeld(); headStatus.fresh = true; vi.useRealTimers() })

  function holdThenOpenOverview (state: string) {
    const store = panelStore()
    const control = open(Panel, store)
    ;(control.vm as any).moveBy('X', 10)
    expect(isHeld(), 'the press waits').toBe(true)
    control.destroy()
    store.getters['printer/getPrinterState'] = state
    const header = open(OverviewActions, store)
    headStatus.fresh = true
    vi.advanceTimersByTime(1500)
    expect(isHeld(), 'the press is dealt with').toBe(false)
    header.destroy()
  }

  it('is not sent while the printer is busy with something else', () => {
    holdThenOpenOverview('busy')
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  })

  it('is still sent once the printer is free, as before', () => {
    holdThenOpenOverview('ready')
    expect(socket.printerGcodeScript).toHaveBeenCalledTimes(1)
  })
})
