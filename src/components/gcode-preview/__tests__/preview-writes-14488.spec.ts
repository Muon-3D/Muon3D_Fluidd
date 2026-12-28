import { shallowMount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { previewPage } from '@/services/gcode-preview/page-state'
import PreviewActions from '../PreviewActions.vue'
import ViewerToggles from '@/components/jobs/ViewerToggles.vue'
import OverviewMixin from '@/mixins/overview'
import SpoolSelectionDialog from '@/components/widgets/spoolman/SpoolSelectionDialog.vue'
import { SocketActions } from '@/api/socketActions'
import { startPrintOnSelected } from '@/services/print-start/selected'

vi.mock('@/services/jobs/preprint', () => ({ preprintFor: vi.fn(async () => ({})) }))
vi.mock('@/services/plate/ask', () => ({ plateNoticeFor: vi.fn() }))
vi.mock('@/services/print-start/selected', () => ({ sayPrintHeld: vi.fn(), startPrintOnSelected: vi.fn(async () => false) }))

function subject () {
  const source = {}
  return {
    state: {
      gcodePreview: { source, file: { filename: 'part.gcode' } },
      config: { uiSettings: { gcodePreview: {}, spoolman: {} } },
      spoolman: { dialog: { show: true, preview: source } }
    },
    getters: {
      'gcodePreview/getWriteBlock': 'Waiting for the original printer to confirm its identity.',
      'files/getDirectory': () => [],
      'gcodePreview/getFile': { filename: 'part.gcode' },
      'gcodePreview/getViewerOption': () => false
    },
    commit: vi.fn(),
    dispatch: vi.fn()
  }
}
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks() })

it('explains a pending identity check even with a ready socket and blocks direct print and open calls', () => {
  const $store = subject()
  const wrapper = shallowMount(PreviewActions, {
    mocks: { $store },
    computed: { socketConnected: () => true, controlReady: () => true, busy: () => false, isMobileViewport: () => false },
    stubs: ['preview-open-menu']
  })
  const vm = wrapper.vm as any
  const print = wrapper.get('[data-tid="preview-print"]')
  expect(print.attributes('disabled')).toBeDefined()
  expect(print.attributes('title')).toMatch(/original printer/)
  vm.printAgain = vi.fn()
  vm.print()
  expect(vm.printAgain).not.toHaveBeenCalled()
  const { requested } = previewPage
  vm.open($store.state.gcodePreview.file)
  expect(previewPage.requested).toBe(requested)
  wrapper.destroy()
})

it('only the zoom setting writes to the printer in ViewerToggles', async () => {
  const $store = subject()
  const wrapper = shallowMount(ViewerToggles, { mocks: { $store }, propsData: { writeBlocked: true } })
  expect(wrapper.get('[data-tid="job-viewer-zoom"]').attributes('disabled')).toBeDefined()
  ;(wrapper.vm as any).zoomed = true
  expect($store.dispatch).not.toHaveBeenCalled()
  await wrapper.find('button').trigger('click')
  expect($store.commit).toHaveBeenCalledWith('gcodePreview/setViewerState', { showExtrusions: true })
  wrapper.destroy()
})

it('checks again after confirmation and at the final print-start gate', async () => {
  const $store = subject()
  $store.getters['gcodePreview/getWriteBlock'] = ''
  const vm = { $store, controlReady: true, busy: false, $confirm: vi.fn(async () => true) }
  const print = (OverviewMixin as any).options.methods.printAgain
  const source = $store.state.gcodePreview.source
  await print.call(vm, 'part.gcode', source)
  expect(startPrintOnSelected).toHaveBeenCalledOnce()
  const gate = vi.mocked(startPrintOnSelected).mock.calls[0][1]
  expect(gate.still?.()).toBe(true)
  vm.$confirm.mockImplementationOnce(async () => {
    $store.state.gcodePreview.source = {}
    return true
  })
  await print.call(vm, 'part.gcode', source)
  expect(gate.still?.()).toBe(false)
  expect(startPrintOnSelected).toHaveBeenCalledOnce()
})

it('refuses a stale spool confirmation before either the spool or the print is sent', async () => {
  const $store = subject()
  $store.getters['gcodePreview/getWriteBlock'] = ''
  const post = vi.spyOn(SocketActions, 'serverSpoolmanPostSpoolId').mockResolvedValue(undefined as never)
  const vm = {
    $store,
    $tc: () => '',
    availableSpools: [],
    filename: 'part.gcode',
    $confirm: async () => { $store.state.gcodePreview.source = {}; return true }
  }
  await (SpoolSelectionDialog as any).options.methods.handleSelectSpool.call(vm)
  expect(post).not.toHaveBeenCalled()
  expect(startPrintOnSelected).not.toHaveBeenCalled()
})

it('does not save a sort setting for a locked preview spool choice', () => {
  const $store = subject()
  const options = (SpoolSelectionDialog as any).options
  const previewLocked = options.computed.previewLocked.get.call({ $store })
  expect(previewLocked).toBe(true)
  options.methods.handleSortOrderKeyChange.call({ $store, previewLocked }, 'id')
  options.methods.handleSortOrderDescChange.call({ $store, previewLocked }, true)
  expect($store.dispatch).not.toHaveBeenCalled()
})
