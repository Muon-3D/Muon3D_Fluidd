import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CloudAccountMenu from '../CloudAccountMenu.vue'
import PhotoFace from '@/components/account/profile/PhotoFace.vue'
import { modelsAssertion } from '@/services/library/assertion'
import { CloudError, cloudApi } from '@/services/muon-cloud/api'
import { forgetOwnAvatar } from '@/services/account/avatar'

vi.mock('@/services/muon-cloud/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/services/muon-cloud/api')>()
  return { ...real, storedToken: () => 'console-token', sessionStamp: () => 'console-token', cloudApi: { ...real.cloudApi, assertion: vi.fn() } }
})
vi.mock('@/services/muon-cloud/account-events', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/services/muon-cloud/account-events')>()
  return { ...real, confirmedAccountId: () => 'a1' }
})
vi.mock('@/services/muon-cloud/state', async () => {
  const Vue = (await import('vue')).default
  return { cloudState: Vue.observable({ account: { id: 'a1', name: 'Jack Smith', email: 'jack@example.test', created_at: 1 }, printers: [] }) }
})
vi.mock('@/services/muon-cloud/centralLogin', () => ({ centralLoginEnabled: () => true, consoleServesPage: () => true }))
vi.mock('@/services/account/state', () => ({ accountState: { approvals: [] }, loadApprovals: async () => {} }))
vi.mock('@/services/account/sign-out', () => ({ beginSignOut: vi.fn() }))
vi.mock('@/components/layout/AppUserMenu.vue', () => ({ __esModule: true, default: { template: '<div />' } }))
vi.mock('@/components/settings/auth/UserPasswordDialog.vue', () => ({ __esModule: true, default: { template: '<div />' } }))
vi.mock('../CloudAccountDialog.vue', () => ({ __esModule: true, default: { template: '<div />' } }))
vi.mock('../LinkPrinterDialog.vue', () => ({ default: { template: '<div />' } }))

function mount () {
  return shallowMount(CloudAccountMenu, {
    mocks: { $store: { state: { config: { apiUrl: 'http://x' }, socket: { open: false } }, getters: { 'config/getDisplayName': 'M1', 'config/getInstances': [], 'auth/getCurrentUser': null } } },
    stubs: { 'v-menu': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' }, 'router-link': { template: '<a><slot /></a>' }, 'frame-icon': true, PhotoFace }
  })
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  forgetOwnAvatar()
  modelsAssertion.clear()
  vi.mocked(cloudApi.assertion).mockReset()
  vi.mocked(cloudApi.assertion).mockRejectedValue(new CloudError('insufficient_scope', 403, undefined, { error: 'insufficient_scope' }))
})
afterEach(() => { forgetOwnAvatar(); modelsAssertion.clear() })

describe('the top bar account button when the console refuses the assertion (KAN-9450)', () => {
  it('asks the console for at most one assertion however often the menu mounts', async () => {
    for (let i = 0; i < 5; i++) {
      const w = mount()
      await flush()
      w.destroy()
    }
    expect(cloudApi.assertion).toHaveBeenCalledTimes(1)
  })
})
