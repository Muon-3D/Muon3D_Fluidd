import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { computed, defineComponent, h, provide, ref } from 'vue'
import type { AccountPrinter } from '../services/account-api'
import { ACCOUNT_PAGE_KEY, type AccountPageState } from '../views/account/page-state'
import AccountOverviewPage from '../views/account/AccountOverviewPage.vue'
import AccountProfilePage from '../views/account/AccountProfilePage.vue'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import AccountSessionsPage from '../views/account/AccountSessionsPage.vue'
import AccountAppsPage from '../views/account/AccountAppsPage.vue'
import AccountPrintersPage from '../views/account/AccountPrintersPage.vue'
import AccountPrivacyPage from '../views/account/AccountPrivacyPage.vue'
import AccountNotificationsPage from '../views/account/AccountNotificationsPage.vue'
import AccountBand from '../views/account/AccountBand.vue'
import { signOut, resetSignOutForTests } from '../services/session'
import { settled } from '../../../tests/unit/settled'

vi.mock('vue-router/composables', () => ({
  useRoute: () => ({ path: '/account', query: {}, hash: '' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}))

function createMockContext (overrides: Partial<AccountPageState> = {}): AccountPageState {
  const me = ref({
    account: {
      id: 'acc-1',
      name: 'Jack Wilson',
      email: 'jack@muon3d.com',
      created_at: 1_735_689_600,
      has_password: true,
      two_step: true
    },
    email_verified: true,
    sign_in: { password: true, passkeys: 1, identities: [], two_step: true, recovery_left: 8, email_links: true },
    passkey_prompt: 'hidden' as const,
    staff_suspended: false
  })
  const printers = ref([
    {
      id: 'p1',
      name: 'Studio M1',
      model: 'M1',
      online: true,
      shared: false,
      last_seen: 1_796_000_000
    }
  ])
  return {
    me,
    printers,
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
    withReauth: vi.fn(async fn => fn({})),
    submitReauth: vi.fn(),
    cancelReauth: vi.fn(),
    ...overrides
  }
}

function mountInShell (Page: unknown, ctx: AccountPageState) {
  const Host = defineComponent({
    name: 'TestShellHost',
    setup () {
      provide(ACCOUNT_PAGE_KEY, ctx)
      return () => h(Page as ComponentOptions<Vue>)
    }
  })
  return mount(Host as unknown as ComponentOptions<Vue>, {
    stubs: {
      'router-link': defineComponent({
        render (this: Vue, createElement): ReturnType<typeof h> {
          return createElement('a', this.$slots.default)
        }
      })
    }
  })
}

function stubFetch () {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = String(input)
    if (url.includes('/v1/me/activity-log')) {
      return new Response(JSON.stringify({
        items: [{ id: 'e1', kind: 'sign_in', device: 'Chrome on Mac', detail: { client: 'control', method: 'passkey' }, at: 1_796_000_000 }],
        next_cursor: null
      }))
    }
    if (url.includes('/v1/me/events')) {
      return new Response(JSON.stringify({
        events: [{ id: 'e1', kind: 'sign_in', device: 'Chrome on Mac', detail: { client: 'control', method: 'passkey' }, at: 1_796_000_000 }]
      }))
    }
    if (url.includes('/v1/me/activity')) {
      return new Response(JSON.stringify({ days: [], printers: [{ id: 'p1', name: 'Studio M1' }] }))
    }
    if (url.includes('/v1/me/passkeys')) {
      return new Response(JSON.stringify({
        passkeys: [{ id: 'pk1', name: 'MacBook Pro', created_at: 1_790_000_000, last_used_at: 1_795_000_000 }]
      }))
    }
    if (url.includes('/v1/me/identities')) {
      return new Response(JSON.stringify({ identities: [] }))
    }
    if (url.includes('/v1/auth/providers')) {
      return new Response(JSON.stringify({
        providers: [
          { id: 'google', enabled: true },
          { id: 'apple', enabled: true },
          { id: 'github', enabled: false, state: 'coming_soon' },
          { id: 'microsoft', enabled: false, state: 'coming_soon' }
        ]
      }))
    }
    if (url.includes('/v1/me/sessions')) {
      return new Response(JSON.stringify({
        sessions: [{ id: 's1', device_label: 'Chrome on macOS', kind: 'browser', created_at: 1_795_000_000, last_used_at: 1_796_000_000, current: true }]
      }))
    }
    if (url.includes('/v1/me/connected-apps')) {
      return new Response(JSON.stringify({
        apps: [
          { client_id: 'fluidd', name: 'Muon3D Fluidd', scopes: ['printers:read'], first_party: true, approved_at: 1_790_000_000 },
          { client_id: 'third-party-1', name: 'PrintMetrics', scopes: ['printers:read'], approved_at: 1_795_000_000 }
        ]
      }))
    }
    if (url.includes('/v1/me/preferences')) {
      return new Response(JSON.stringify({
        preferences: { notify_security: true, notify_sharing: true, notify_product: false }
      }))
    }
    if (url.includes('/v1/me/exports')) {
      return new Response(JSON.stringify({ exports: [] }))
    }
    return new Response(JSON.stringify({}), { status: 404 })
  }))
}

// The account calls load the OAuth module with a dynamic import. Load it once up front: its first (cold) transform can take
// longer than any fixed number of ticks on a slow runner.
beforeAll(async () => { await import('../services/oauth') })

/** What the page shows, however long a slow machine takes to show it: no fixed number of rounds (KAN-13965). */
const shown = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 10 })

// The account pages' own bearer (KAN-9877), so no sign-in round trip comes first.
beforeEach(() => localStorage.setItem('muon.accounts.token', 'account-token'))

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetSignOutForTests()
})

describe('accounts.muon3d.com Account pages', () => {
  it('renders AccountBand with initials avatar and member since tag', () => {
    const w = mount(AccountBand as unknown as ComponentOptions<Vue>, {
      propsData: { name: 'Jack Wilson', email: 'jack@muon3d.com', createdAt: 1_735_689_600 },
      stubs: ['muon-scene']
    })
    expect(w.find('[data-tid="account-band-avatar"]').text().trim()).toBe('J')
    expect(w.text()).toContain('Jack Wilson')
    expect(w.text()).toContain('jack@muon3d.com')
    expect(w.text()).toContain('Member since')
    w.destroy()
  })

  it('renders Overview with printers, security check-up, spool, and NO Muon3D apps card', async () => {
    stubFetch()
    const w = mountInShell(AccountOverviewPage, createMockContext())
    await shown(() => {
      expect(w.text()).toContain('Studio M1')
      expect(w.text()).toContain('Security check-up')
      expect(w.text()).toContain('Recent sign-ins')
      expect(w.text()).toContain('Printing activity')
      expect(w.find('[data-tid="spool-announce"]').exists()).toBe(true)
    })
    await settled(fetch)
    // Never a false state: no live word, no connection badge, a labelled link to Control.
    expect(w.text()).toContain('Status in Muon3D Print')
    expect(w.text()).not.toMatch(/Ready|Offline|Printing\b(?! activity)|Cloud|Wi-Fi|Bluetooth/)
    expect(w.find('[data-tid="overview-printer-open"]').attributes('aria-label')).toBe('Open Studio M1 in Muon3D Print')
    expect(w.find('[data-tid="spool-announce"]').exists()).toBe(true)
    expect(w.text()).toContain('Security check-up')
    expect(w.text()).toContain('Printing activity')
    expect(w.text()).toContain('Recent sign-ins')
    expect(w.text()).not.toContain('Your Muon3D apps')
    w.destroy()
  })

  it('Overview puts reported jobs first and links to the full list after five rows', async () => {
    stubFetch()
    const printers = ref<AccountPrinter[]>(Array.from({ length: 12 }, (_, i) => ({
      id: String(i), name: 'Printer ' + i, last_used_at: 100 - i, last_route: 'ble'
    })))
    printers.value[11].job = { read_at: Date.now() / 1000, state: 'printing', filename: 'Clips.gcode', progress: 0.42 }
    printers.value[10].job = { read_at: Date.now() / 1000, state: 'paused', filename: 'Case.gcode', progress: 0.6 }
    const w = mountInShell(AccountOverviewPage, createMockContext({ printers }))
    await settled(fetch)
    const rows = w.findAll('[data-tid="overview-printer-row"]')
    expect(rows.length).toBe(5)
    expect(rows.at(0).text()).toContain('Clips · 42%')
    expect(rows.at(0).text()).toContain('Printing')
    expect(rows.at(1).text()).toContain('Case · 60% · paused')
    expect(rows.at(1).text()).toContain('Paused')
    expect(rows.at(2).text()).toContain('Printer 0')
    expect(rows.at(2).text()).toContain('Bluetooth')
    expect(rows.at(2).text()).toContain('Status in Muon3D Print')
    expect(w.text()).toContain('5 of 12 · printing first, then most recently used')
    expect(w.find('[data-tid="overview-printers-more"]').text()).toBe('View all 12 printers')
    expect(w.find('[data-tid="account-find-printer"]').text()).toBe('Add a printer')
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/job'))).toBe(false)
    w.destroy()
  })

  it.each([
    [new Date(2026, 10, 30), ['DEC', 'MAR', 'JUN', 'SEP', 'NOV']],
    [new Date(2026, 0, 1), ['FEB', 'MAY', 'AUG', 'NOV', 'JAN']],
    [new Date(2024, 1, 29), ['MAR', 'JUN', 'SEP', 'DEC', 'FEB']]
  ] as const)('labels the five positions around the rolling spool at %s', async (date, expected) => {
    stubFetch()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(date)
    const w = mountInShell(AccountOverviewPage, createMockContext())
    try {
      await settled(fetch)
      const labels = w.findAll('.sp-month').wrappers
      expect(labels.map(node => node.text())).toEqual(expected)
      expect(new Set(labels.map(node => node.attributes('x') + ',' + node.attributes('y'))).size).toBe(5)
      for (const label of labels) {
        expect(Math.hypot(Number(label.attributes('x')), Number(label.attributes('y')) - 3)).toBeCloseTo(167, 0)
      }
    } finally {
      w.destroy()
      vi.useRealTimers()
    }
  })

  it('fills the last row when the activity response has no busiest printer', async () => {
    stubFetch()
    const w = mountInShell(AccountOverviewPage, createMockContext())
    await settled(fetch)
    expect(w.findAll('.sp-stat')).toHaveLength(3)
    expect(w.find('.sp-stats--three').exists()).toBe(true)
    expect(w.find('[data-tid="activity-toggle"]').exists()).toBe(false)
    w.destroy()
  })

  it('Overview counts down the printing estimate, holds paused time and stops on removal', async () => {
    stubFetch()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const job = { read_at: Date.now() / 1000, state: 'printing', progress: 0.5, print_duration: 3610 }
    const printers = ref<AccountPrinter[]>([
      { id: 'a', name: 'Printer A', job },
      { id: 'b', name: 'Printer B', job: { ...job, state: 'paused' } }
    ])
    const w = mountInShell(AccountOverviewPage, createMockContext({ printers }))
    try {
      await settled(fetch)
      const times = () => w.findAll('[data-tid="printer-timer"]').wrappers.map(t => t.text())
      expect(times()).toEqual(['1:00:10 left', '1:00:10 left'])
      await vi.advanceTimersByTimeAsync(11000)
      expect(times()).toEqual(['0:59:59 left', '1:00:10 left'])
      printers.value = [{ id: 'a', name: 'Printer A', job: { ...job, read_at: Date.now() / 1000, print_duration: 2 } }]
      await w.vm.$nextTick()
      expect(times()).toEqual(['0:00:02 left'])
      await vi.advanceTimersByTimeAsync(3000)
      expect(times()).toEqual([])
      expect(w.find('[data-tid="overview-printer-row"]').text()).toContain('Printing')
      printers.value = [{ id: 'a', name: 'Printer A', job }]
      await w.vm.$nextTick()
      expect(vi.getTimerCount()).toBe(1)
    } finally {
      w.destroy()
      const timers = vi.getTimerCount()
      vi.useRealTimers()
      expect(timers).toBe(0)
    }
  })

  it('Overview: Recent activity loads 5, then See all appends 20 by cursor and Show less collapses', async () => {
    const items = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({
      id: `e${from + i}`, kind: 'password_changed', device: 'Chrome on Mac', detail: {}, at: 1_796_000_000 - (from + i) * 60
    }))
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('/v1/me/activity-log')) {
        calls.push(url)
        return new Response(JSON.stringify(url.includes('cursor=c1')
          ? { items: items(5, 20), next_cursor: null }
          : url.includes('kind=sign_in') ? { items: [], next_cursor: null } : { items: items(0, 5), next_cursor: 'c1' }))
      }
      if (url.includes('/v1/me/activity')) return new Response(JSON.stringify({ days: [], printers: [] }))
      return new Response('{}', { status: 404 })
    }))
    const w = mountInShell(AccountOverviewPage, createMockContext())
    await shown(() => {
      expect(w.findAll('[data-tid="activity-row"]')).toHaveLength(5)
      expect(w.text()).toContain('No sign-ins yet.')
    })
    await settled(fetch)
    expect(w.text()).toContain('Changed your password')
    expect(w.text()).toContain('No sign-ins yet.')
    expect(w.get('.ov-activity header [data-tid="activity-toggle"]').text()).toBe('See all')
    await w.find('[data-tid="activity-toggle"]').trigger('click')
    await shown(() => expect(w.findAll('[data-tid="activity-row"]')).toHaveLength(25))
    await settled(fetch)
    expect(calls.some(u => u.includes('limit=20') && u.includes('cursor=c1'))).toBe(true)
    expect(w.findAll('[data-tid="activity-row"]')).toHaveLength(25)
    expect(w.find('[data-tid="activity-more"]').exists()).toBe(false)
    await w.find('[data-tid="activity-toggle"]').trigger('click')
    expect(w.findAll('[data-tid="activity-row"]')).toHaveLength(5)
    w.destroy()
  })

  it('Overview: each card owns its error, and the empty spool says what to expect', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('/v1/me/activity-log')) return new Response(JSON.stringify({ title: 'down' }), { status: 500 })
      if (url.includes('/v1/me/activity')) return new Response(JSON.stringify({ days: [], printers: [] }))
      return new Response('{}', { status: 404 })
    }))
    const w = mountInShell(AccountOverviewPage, createMockContext())
    await shown(() => {
      expect(w.text()).toContain("Couldn't load your recent sign-ins.")
      expect(w.text()).toContain("Couldn't load your recent activity.")
      expect(w.text()).toContain('Studio M1')
    })
    expect(w.text()).toContain('Activity appears as your printers report it')
    expect(w.text()).toContain('Studio M1')
    w.destroy()
  })

  it('Overview: shows a check-up skeleton, not "All done", until the account has loaded', async () => {
    stubFetch()
    const ctx = createMockContext()
    ctx.me.value = null as never
    const w = mountInShell(AccountOverviewPage, ctx)
    // Everything the page asked for has answered, and the check-up still waits for the account.
    await settled(fetch)
    expect(w.text()).toContain('Studio M1')
    expect(w.find('[data-tid="checkup-loading"]').exists()).toBe(true)
    expect(w.text()).not.toContain('All done')
    w.destroy()
  })

  it('renders Profile, Security, Sessions, Apps (excluding first-party), Printers, Privacy, Notifications', async () => {
    stubFetch()
    const ctx = createMockContext()

    const profile = mountInShell(AccountProfilePage, ctx)
    expect(profile.text()).toContain('Jack Wilson')
    expect(profile.text()).toContain('Verified')
    profile.destroy()

    const security = mountInShell(AccountSecurityPage, ctx)
    await shown(() => {
      expect(security.text()).toContain('MacBook Pro')
      expect(security.text()).toContain('Two-step verification')
      expect(security.text()).toContain('Signed in with')
    })
    security.destroy()

    const sessions = mountInShell(AccountSessionsPage, ctx)
    await shown(() => {
      expect(sessions.text()).toContain('This device')
      expect(sessions.text()).toContain('Mac')
    })
    sessions.destroy()

    const apps = mountInShell(AccountAppsPage, ctx)
    await shown(() => expect(apps.text()).toContain('PrintMetrics'))
    await settled(fetch)
    expect(apps.text()).not.toContain('Muon3D Fluidd')
    apps.destroy()

    const printers = mountInShell(AccountPrintersPage, ctx)
    await shown(() => expect(printers.text()).toContain('Studio M1'))
    printers.destroy()

    const privacy = mountInShell(AccountPrivacyPage, ctx)
    await shown(() => {
      expect(privacy.text()).toContain('Download your data')
      expect(privacy.text()).toContain('Delete account')
    })
    privacy.destroy()

    const notifications = mountInShell(AccountNotificationsPage, ctx)
    await shown(() => {
      expect(notifications.text()).toContain('Sign-in alerts')
      expect(notifications.text()).toContain('Always on')
    })
    notifications.destroy()
  })

  it('a refused sign-in trip shows the page\'s load error, never a blank page (Notifications)', async () => {
    // A trip to sign-in was made a moment ago: a second is refused (KAN-9877), and the 401 stays on this page.
    sessionStorage.setItem('muon.accounts.signin-trip', String(Date.now()))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'ended' }), { status: 401 })))
    const w = mountInShell(AccountNotificationsPage, createMockContext())
    await shown(() => {
      expect(w.find('[data-tid="notifications-load-error"]').exists()).toBe(true)
      expect(w.text()).toContain('Sign in again')
    })
    w.destroy()
    sessionStorage.clear()
  })

  it('signOut clears stored cloud tokens and posts a form once to /logout', async () => {
    // The first step of a sign-out ends this client's own session with the service (KAN-13965).
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    localStorage.setItem('muon.accounts.token', 'tok')
    localStorage.setItem('muon.accounts.refresh', 'ref')
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    await signOut()
    await signOut()
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
    expect(submit).toHaveBeenCalledTimes(1)
    const form = document.body.querySelector('form')!
    expect(form.method.toLowerCase()).toBe('post')
    expect(form.action).toMatch(/\/logout$/)
    // Client `accounts` and its registered post-logout redirect (KAN-9877).
    expect(Object.fromEntries([...form.querySelectorAll('input')].map(input => [input.name, input.value]))).toEqual({
      client_id: 'accounts', post_logout_redirect_uri: `${window.location.origin}/signin`
    })
    form.remove()
  })

  it('signOut resets its leaving flag when the form post fails, so a second click works', async () => {
    // The first step of a sign-out ends this client's own session with the service (KAN-13965).
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit')
      .mockImplementationOnce(() => { throw new Error('navigation failed') })
      .mockImplementation(() => {})
    await expect(signOut()).rejects.toThrow('navigation failed')
    await signOut()
    expect(submit).toHaveBeenCalledTimes(2)
    document.body.querySelector('form')?.remove()
  })

  it('keeps src/accounts free of Vuetify, Vuex store, Moonraker, and hardcoded hex colours', () => {
    const accountsRoot = resolve(__dirname, '..')
    const files: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry)
        const st = statSync(full)
        if (st.isDirectory()) {
          if (entry === '__tests__') continue
          walk(full)
        } else if (/\.(ts|vue)$/.test(entry)) {
          files.push(full)
        }
      }
    }
    walk(accountsRoot)

    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      expect(text, `forbidden import in ${file}`).not.toMatch(/from\s+['"][^'"]*(?:vuetify|moonraker|\/store\/|@\/store)/i)
      expect(text, `Muon3D Print sign-out imported in ${file}`).not.toMatch(/beginSignOut|signOutNow/)
      if (file.includes(`${join('views', 'account')}`) || file.includes(`${join('accounts', 'ui')}`)) {
        expect(text, `hardcoded hex colour in ${file}`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      }
    }
  })
})
