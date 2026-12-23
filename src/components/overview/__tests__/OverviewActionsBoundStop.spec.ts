import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OverviewActions from '@/components/overview/OverviewActions.vue'
import { panelStore, panelStubs, waits } from '@/components/control/__tests__/panel-fixture'
import { EventBus } from '@/eventBus'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn(), printerPrintPause: vi.fn(), printerPrintResume: vi.fn(), printerPrintCancel: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'walnut', isForeignSlug: () => false, isActiveSlug: () => true, knownPrinters: () => [] }))
vi.mock('@/eventBus', () => ({ EventBus: { $emit: vi.fn(), bus: { $emit: vi.fn() } } }))

// "Stop print" cancels the job that was on screen when it was asked about, or nothing.
describe('Stop print on the Overview header', () => {
  beforeEach(() => vi.clearAllMocks())

  async function press (meanwhile: (store: any) => void) {
    const store = panelStore() as any
    store.getters['printer/getPrinterState'] = 'printing'
    store.getters['config/getDisplayName'] = 'Walnut'
    store.getters['config/getCurrentInstance'] = { endpointId: 'aa' }
    store.state.printer.printer = { ...store.state.printer.printer, print_stats: { state: 'printing', filename: 'part.gcode', print_duration: 100 } }
    store.state.history = { jobs: [{ job_id: '7', status: 'in_progress' }] }
    const $confirm = vi.fn(async () => { meanwhile(store); return true })
    const wrapper = mount(OverviewActions, {
      mocks: { $store: store, $waits: waits, $confirm, $route: { params: {}, path: '/' } },
      stubs: { ...panelStubs, RouterLink: true, FrameIcon: true, VIcon: true }
    })
    await (wrapper.vm as any).stopPrint()
    expect($confirm).toHaveBeenCalledOnce()
  }

  it('is sent for the same job', async () => {
    await press(() => {})
    expect(socket.printerPrintCancel).toHaveBeenCalledOnce()
  })

  it('is not sent once the job has changed', async () => {
    await press(store => { store.state.history = { jobs: [{ job_id: '8', status: 'in_progress' }] } })
    expect(socket.printerPrintCancel).not.toHaveBeenCalled()
    expect(EventBus.$emit).toHaveBeenCalledWith('The print on Walnut changed before you confirmed, so nothing was sent.', { type: 'warning' })
  })

  it('is not sent once the page shows another printer', async () => {
    await press(store => {
      store.getters['config/getDisplayName'] = 'Maple'
      store.getters['config/getCurrentInstance'] = { endpointId: 'bb' }
    })
    expect(socket.printerPrintCancel).not.toHaveBeenCalled()
    expect(EventBus.$emit).toHaveBeenCalledWith('You switched to Maple, so nothing was sent to Walnut.', { type: 'warning' })
  })
})
