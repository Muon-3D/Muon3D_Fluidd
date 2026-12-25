import { shallowMount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import SpoolSelectionDialog from '../SpoolSelectionDialog.vue'

vi.mock('qr-scanner', () => ({ default: { hasCamera: async () => true } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverFilesMetadata: vi.fn(), serverFilesGetDirectory: vi.fn() } }))
vi.mock('@/services/printer-pages', () => ({ printerHomePath: () => '/' }))

it('is made by being opened (KAN-13770): the spool in use is chosen and the camera starts all the same', async () => {
  const $store = {
    state: {
      spoolman: { dialog: { show: true }, activeSpool: 7, availableSpools: [] },
      printer: { printer: { print_stats: {} } },
      config: { apiUrl: '', uiSettings: { spoolman: { preferDeviceCamera: true } } }
    },
    getters: { 'webcams/getWebcamById': () => undefined, 'files/getFile': () => undefined, 'server/componentSupport': () => false },
    commit: vi.fn()
  }
  const wrapper = shallowMount(SpoolSelectionDialog, { mocks: { $store }, render: (h: any) => h('div') } as any)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect((wrapper.vm as any).selectedSpoolId).toBe(7)
  expect((wrapper.vm as any).cameraScanSource).toBe('device')
})
