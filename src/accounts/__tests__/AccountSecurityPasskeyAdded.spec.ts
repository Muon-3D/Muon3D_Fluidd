import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, provide, ref } from 'vue'
import { accountsApi } from '../services/account-api'
import { startAccountView } from '../services/shown-account'
import { ACCOUNT_PAGE_KEY, type AccountPageState } from '../views/account/page-state'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import { settled } from '../../../tests/unit/settled'

vi.mock('vue-router/composables', () => ({
  useRoute: () => ({ path: '/account/security', query: {}, hash: '' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}))

vi.mock('@/services/account/webauthn', () => ({
  passkeysSupported: () => true,
  createPasskey: vi.fn(async () => ({ id: 'cred-1', type: 'public-key', response: {} })),
  cancelledPasskey: () => false,
  usePasskey: vi.fn(),
  deviceLabel: () => 'Test device'
}))

beforeAll(async () => { await import('../services/oauth') })

/** What the page shows, however long a slow machine takes to show it: no fixed number of rounds (KAN-13965). */
const shown = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 10 })
const tid = (id: string) => `[data-tid="${id}"]`

function ctx (): AccountPageState {
  return {
    me: ref({
      account: { id: 'a', name: 'Jack', email: 'j@muon3d.com', created_at: 1_735_689_600, has_password: true, two_step: false },
      email_verified: true,
      sign_in: { password: true, passkeys: 1, identities: [], two_step: false, recovery_left: 0, email_links: true },
      passkey_prompt: 'hidden' as const,
      staff_suspended: false
    }),
    printers: ref([]),
    printersLoaded: ref(true),
    loading: ref(false),
    online: ref(true),
    writesDisabled: computed(() => false),
    deleting: computed(() => false),
    firstLoadError: ref(null),
    reloadKey: ref(0),
    reauth: ref({ open: false, needsCode: false, hasPassword: true, hasPasskey: true, reason: '' }),
    reportFirstLoadError: vi.fn(),
    retry: vi.fn(),
    refreshMe: vi.fn(async () => {}),
    refreshPrinters: vi.fn(async () => {}),
    withReauth: vi.fn(async fn => withReauth(fn)),
    submitReauth: vi.fn(),
    cancelReauth: vi.fn()
  } as unknown as AccountPageState
}

// What the "confirm it's you" box does; closing it makes no call and gives nothing back.
let withReauth: (fn: (body: object) => Promise<unknown>) => Promise<unknown> = fn => fn({})
let calls: Array<{ method: string, url: string }>
let othersStatus = 200

function stubFetch () {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    calls.push({ method, url })
    if (url === '/v1/me') return Response.json({ account: { id: 'a' } })
    if (url.includes('/v1/me/sessions') && method === 'DELETE') {
      return othersStatus === 200
        ? new Response(JSON.stringify({ ok: true, ended: 2 }))
        : new Response(JSON.stringify({ title: 'Server trouble' }), { status: 500, headers: { 'content-type': 'application/problem+json' } })
    }
    if (url.includes('/v1/me/passkeys/options')) {
      return new Response(JSON.stringify({ ceremony_id: 'c1', options: { publicKey: {} } }))
    }
    if (url.includes('/v1/me/passkeys') && method === 'POST') {
      return new Response(JSON.stringify({ id: 'pk2', name: 'Test device' }))
    }
    if (url.includes('/v1/me/passkeys')) return new Response(JSON.stringify({ passkeys: [] }))
    if (url.includes('/v1/me/identities')) return new Response(JSON.stringify({ identities: [] }))
    if (url.includes('/v1/auth/providers')) return new Response(JSON.stringify({ providers: [] }))
    return new Response(JSON.stringify({}))
  }))
}

const otherDeleteCalls = () => calls.filter(c => c.method === 'DELETE' && c.url.includes('/v1/me/sessions?scope=others'))

function mountPage () {
  const state = ctx()
  const Host = defineComponent({
    setup () {
      provide(ACCOUNT_PAGE_KEY, state)
      return () => h(AccountSecurityPage as ComponentOptions<Vue>)
    }
  })
  return mount(Host as unknown as ComponentOptions<Vue>, {
    stubs: { 'router-link': defineComponent({ render (this: Vue, c): ReturnType<typeof h> { return c('a', this.$slots.default) } }) }
  })
}

async function addPasskey () {
  const w = mountPage()
  await shown(() => expect(w.find(tid('passkey-add')).exists()).toBe(true))
  await w.find('[data-tid="passkey-add"]').trigger('click')
  return w
}

let view: ReturnType<typeof startAccountView>
beforeEach(async () => {
  view = startAccountView()
  localStorage.setItem('muon.accounts.token', 'account-token')
  othersStatus = 200
  withReauth = fn => fn({})
  stubFetch()
  await accountsApi.me()
})

afterEach(() => {
  view.close()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Security page: after adding a passkey (KAN-12670)', () => {
  it('stays on the page, shows "Passkey added" and a Sign out other devices link, and makes no sign-out call', async () => {
    const w = await addPasskey()
    await shown(() => expect(w.find(tid('passkey-added')).exists()).toBe(true))
    await settled(fetch)
    expect(w.find('[data-tid="passkey-added"]').text()).toContain('Passkey added')
    expect(w.find('[data-tid="sign-out-others"]').text()).toBe('Sign out other devices')
    expect(w.find('[data-tid="security-passkeys"]').exists()).toBe(true)
    expect(otherDeleteCalls()).toHaveLength(0)
    w.destroy()
  })

  it('closing the confirmation adds nothing and says nothing', async () => {
    const closed = vi.fn(async () => undefined)
    withReauth = closed
    const w = await addPasskey()
    await shown(() => expect(closed).toHaveBeenCalled())
    await settled(fetch)
    expect(w.find('[data-tid="passkey-added"]').exists()).toBe(false)
    expect(calls.filter(c => c.method === 'POST' && c.url.endsWith('/v1/me/passkeys'))).toHaveLength(0)
    w.destroy()
  })

  it('the link opens the confirm, and Cancel makes no call', async () => {
    const w = await addPasskey()
    await shown(() => expect(w.find(tid('sign-out-others')).exists()).toBe(true))
    await w.find('[data-tid="sign-out-others"]').trigger('click')
    expect(w.text()).toContain('Sign out every other device? This device stays signed in.')
    await w.find('[data-dialog-cancel]').trigger('click')
    await shown(() => expect(w.text()).not.toContain('This device stays signed in.'))
    await settled(fetch)
    expect(otherDeleteCalls()).toHaveLength(0)
    w.destroy()
  })

  it('confirming calls DELETE /v1/me/sessions?scope=others once and shows the success message', async () => {
    const w = await addPasskey()
    await shown(() => expect(w.find(tid('sign-out-others')).exists()).toBe(true))
    await w.find('[data-tid="sign-out-others"]').trigger('click')
    await w.find('[data-tid="confirm-sign-out-others"]').trigger('click')
    await shown(() => expect(w.find(tid('others-signed-out')).exists()).toBe(true))
    expect(otherDeleteCalls()).toHaveLength(1)
    expect(w.find('[data-tid="others-signed-out"]').text()).toBe('Other devices are signed out.')
    w.destroy()
  })

  it('a failed call shows a clear error, keeps the user on the page, and allows a retry', async () => {
    othersStatus = 500
    const w = await addPasskey()
    await shown(() => expect(w.find(tid('sign-out-others')).exists()).toBe(true))
    await w.find('[data-tid="sign-out-others"]').trigger('click')
    await w.find('[data-tid="confirm-sign-out-others"]').trigger('click')
    await shown(() => expect(w.find(tid('others-error')).exists()).toBe(true))
    expect(otherDeleteCalls()).toHaveLength(1)
    expect(w.find('[data-tid="others-error"]').text().length).toBeGreaterThan(0)
    expect(w.find('[data-tid="passkey-added"]').exists()).toBe(true)
    expect(w.find('[data-tid="sign-out-others"]').exists()).toBe(true)
    w.destroy()
  })
})
