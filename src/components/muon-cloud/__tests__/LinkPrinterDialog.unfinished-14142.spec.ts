/** KAN-14142: "none found" is the last word of a search that was through, not of one that waits or was ended. */
import Vue from 'vue'
import Vuetify from 'vuetify'
import { shallowMount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { discoveryState } from '@/services/muon-cloud/discovery'
import LinkPrinterDialog from '../LinkPrinterDialog.vue'

vi.mock('@/services/muon-cloud/discovery', async () => ({
  ...await vi.importActual<typeof import('@/services/muon-cloud/discovery')>('@/services/muon-cloud/discovery'),
  discoverPrinters: vi.fn(async () => {}),
  refreshLinkStates: vi.fn(async () => {}),
  refreshCloudNearby: vi.fn(async () => {})
}))
Vue.use(Vuetify)

const NONE = 'No Muon3D printers found on your network.'
const before = { ...discoveryState }
afterEach(() => { Object.assign(discoveryState, before) })

it.each([
  ['waits for the open printer', { waiting: true, startedAt: 0, finishedAt: 0 }, 'The search waits until the printer is connected again.'],
  ['was ended by an opening, a press or a lost connection', { waiting: false, startedAt: 20, finishedAt: 10 }, 'This network has not been searched to the end yet.'],
  ['was through', { waiting: false, startedAt: 20, finishedAt: 30 }, NONE]
])('KAN-14142: the link dialog, when the search %s', async (_what, state, says) => {
  Object.assign(discoveryState, { scanning: false, cloudChecked: true, found: [], cloud: [], ...state })
  const text = shallowMount(LinkPrinterDialog, {
    vuetify: new Vuetify(),
    propsData: { value: true },
    stubs: { VDialog: { template: '<div><slot /></div>' }, VCard: { template: '<div><slot /></div>' }, VCardText: { template: '<div><slot /></div>' }, AppBtn: true }
  }).text()
  expect(text).toContain(says)
  if (says !== NONE) expect(text).not.toContain(NONE)
})
