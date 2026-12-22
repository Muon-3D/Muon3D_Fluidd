import { mount, shallowMount, type Wrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DeletionBanner from '@/components/account/DeletionBanner.vue'
import CloudAccountMenu from '@/components/muon-cloud/CloudAccountMenu.vue'
import { accountState, loadMe } from '@/services/account/state'
import { cloudState } from '@/services/muon-cloud/state'
import { deletionState } from '@/services/muon-cloud/deletion'
import { TOKEN_KEY, setCloudBaseUrl } from '@/services/muon-cloud/api'

const beginSignOut = vi.hoisted(() => vi.fn(async () => {}))
const signOutNow = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/services/account/sign-out', async (actual) => ({ ...(await actual() as object), beginSignOut, signOutNow }))
vi.mock('@/services/library/store', () => ({
  libraryState: { enabled: false, usedBytes: null },
  libraryItems: () => [],
  libraryPrints: () => [],
  refreshLibrary: async () => {},
  watchLibraryAccount: () => {}
}))

const NOW = 1_800_000_000

class FakeConsole {
  account = { id: 'a1', email: 'jack@muon3d.com', name: 'Jack', created_at: NOW - 1000, has_password: true, two_step: false, deletion: null as null | { requested_at: number, delete_after: number } }

  tokens = new Map([['token-jack', 'a1']])

  fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    const token = new Headers(init.headers).get('authorization')?.replace('Bearer ', '')
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
    if (!token || this.tokens.get(token) !== 'a1') return json({ error: 'the account changed' }, 401)
    if (method === 'GET' && url.pathname === '/v1/me') return json({ account: this.account, endpoint_id: null, session_id: 'browser-here' })
    if (method === 'POST' && url.pathname === '/v1/me/deletion/cancel') { this.account.deletion = null; return json({ ok: true, account: this.account }) }
    return json({ error: `unhandled ${method} ${url.pathname}` }, 404)
  })
}

const dialog = { props: ['value', 'title'], template: '<div v-if="value" class="dialog"><h2>{{ title }}</h2><slot/><slot name="actions"/></div>' }
const stubs = { M3Dialog: dialog, 'm3-dialog': dialog, 'frame-icon': true, 'router-link': { template: '<a><slot/></a>' } }
const settle = async () => { await new Promise(resolve => setTimeout(resolve)); await new Promise(resolve => setTimeout(resolve)) }
const tid = (w: Wrapper<Vue>, id: string) => w.find(`[data-tid="${id}"]`)
describe('account journeys against one stateful console', () => {
  let console: FakeConsole
  beforeEach(async () => {
    console = new FakeConsole(); vi.stubGlobal('fetch', console.fetch)
    setCloudBaseUrl('https://console.test'); localStorage.setItem(TOKEN_KEY, 'token-jack')
    cloudState.account = { ...console.account }; accountState.accountId = 'a1'; accountState.me = null
    accountState.sessions = null; accountState.events = null; deletionState.deleteAfter = null
    await loadMe()
  })

  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); setCloudBaseUrl(null) })

  it('keeps a pending account from the deletion banner', async () => {
    console.account.deletion = { requested_at: NOW, delete_after: NOW + 14 * 86400 }
    await loadMe()
    const banner = mount(DeletionBanner, { stubs }); await settle(); expect(banner.text()).toContain('Your account will be deleted on')
    await tid(banner, 'deletion-keep').trigger('click'); await settle()
    expect(console.account.deletion).toBeNull(); expect(deletionState.deleteAfter).toBeNull(); expect(banner.vm.$data.error).toBe('')
  })

  it('menu sign-out is one click and never opens the choice page', async () => {
    const vm = shallowMount(CloudAccountMenu, {
      mocks: { $store: { state: { socket: {}, config: {} }, getters: { 'auth/getCurrentUser': null, 'config/getInstances': [], 'config/getDisplayName': 'Printer' }, dispatch: vi.fn() } },
      stubs: { 'v-menu': { template: '<div><slot/><slot name="activator" :on="{}" :attrs="{}"/></div>' }, AppBtn: true }
    })
    await tid(vm, 'account-sign-out').trigger('click'); await settle()
    expect(beginSignOut).toHaveBeenCalledOnce(); expect(vm.text()).not.toContain('Sign out of this browser')
  })
})
