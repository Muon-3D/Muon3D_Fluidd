import { mount } from '@vue/test-utils'
import Vue from 'vue'
import VueRouter from 'vue-router'
import VueI18n from 'vue-i18n'
import en from '@/locales/en.yaml'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CloudAccountMenu from '../CloudAccountMenu.vue'
import AccountMenuSections from '../AccountMenuSections.vue'
import { THEME_CHOICES, languageLabel } from '@/services/account/menu-model'
import { LIBRARY_URL } from '@/services/suite/products'

const cloud = vi.hoisted(() => ({ state: null as any }))
vi.mock('@/services/muon-cloud/state', async () => {
  const V = (await import('vue')).default
  cloud.state = V.observable({ account: null, printers: [], activePrinterId: null })
  return { cloudState: cloud.state }
})
vi.mock('@/services/muon-cloud/centralLogin', () => ({ centralLoginEnabled: () => true, consoleServesPage: () => true }))
vi.mock('@/services/muon-cloud/reachable', () => ({ reachState: { reachable: true }, watchCloudReachable: () => () => {} }))
vi.mock('@/services/account/state', () => ({ accountState: { approvals: [] }, loadApprovals: async () => {} }))
vi.mock('@/services/account/sign-out', () => ({ beginSignOut: vi.fn(), forgetThisDevice: vi.fn() }))
vi.mock('@/components/layout/AppUserMenu.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/settings/auth/UserPasswordDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../CloudAccountDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../LinkPrinterDialog.vue', () => ({ default: { template: '<div />' } }))

Vue.use(VueI18n)
const i18n = new VueI18n({ locale: 'en', messages: { en } })
const dispatch = vi.fn()
const routerPush = vi.fn()

function open (opts: { mode?: string, router?: VueRouter, endpointId?: string } = {}) {
  return mount(CloudAccountMenu, {
    router: opts.router,
    i18n,
    mocks: {
      $store: {
        state: { config: { apiUrl: 'http://x', uiSettings: { theme: { isDark: true, mode: opts.mode ?? 'dark' }, general: { locale: 'en' } } }, socket: { open: false } },
        getters: { 'config/getDisplayName': 'M1', 'config/getInstances': opts.endpointId ? [{ apiUrl: 'http://x', endpointId: opts.endpointId }] : [], 'auth/getCurrentUser': null },
        dispatch
      },
      ...(opts.router ? {} : { $router: { push: routerPush } })
    },
    stubs: {
      'v-menu': { props: { closeOnContentClick: { type: Boolean, default: true } }, template: '<div class="v-menu-stub" :data-close-on-content="String(closeOnContentClick)"><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' },
      ...(opts.router ? {} : { 'router-link': { template: '<a><slot /></a>' } }),
      'frame-icon': true,
      AppBtn: { template: '<button @click="$emit(\'click\')"><slot /></button>' },
      'photo-face': true
    }
  })
}

const signIn = (staff_role?: unknown) => { cloud.state.account = { id: 'a', name: 'Sample Person', email: 'sample@example.test', created_at: 1, staff_role } }

afterEach(() => { cloud.state.account = null; cloud.state.printers = []; dispatch.mockClear(); routerPush.mockClear(); Vue.config.silent = false })

describe('signed out menu (frame 2.8)', () => {
  it('offers a more button and the sign-in card with both ways in', () => {
    const w = open()
    expect(w.find('[data-tid="topbar-more"]').exists()).toBe(true)
    const card = w.find('[data-tid="signin-card"]')
    expect(card.text()).toContain('Sign in to reach your printers from anywhere and share them')
    expect(card.find('[data-tid="menu-sign-in"]').text()).toBe('Sign in')
    expect(card.find('[data-tid="menu-create-account"]').text()).toBe('Create account')
    expect(w.find('[data-tid="account"]').exists()).toBe(false)
    w.destroy()
  })

  it('Share printers is a live row that opens ?share (the share sheet), with no sign-out and no staff group', () => {
    Vue.use(VueRouter)
    const router = new VueRouter({ mode: 'abstract' })
    const push = vi.spyOn(router, 'push').mockResolvedValue(undefined as never)
    const w = open({ router })
    const row = w.find('[data-tid="menu-share"]')
    expect(row.attributes('aria-disabled')).toBeUndefined()
    expect(row.classes()).not.toContain('ams__off')
    expect(row.element.tagName).toBe('BUTTON')
    expect(row.find('[data-tid="menu-lock"]').exists()).toBe(true)
    row.trigger('click')
    expect(push).toHaveBeenCalledWith({ query: { share: '1' } })
    expect(w.find('[data-tid="account-sign-out"]').exists()).toBe(false)
    expect(w.find('[data-tid="account-forget-device"]').exists()).toBe(false)
    expect(w.find('[data-tid="account-staff-group"]').exists()).toBe(false)
    w.destroy()
  })

  it('carries Library as an external link, Slicer and the app, and the Help group', () => {
    const w = open()
    const lib = w.find('[data-tid="menu-library"]')
    expect(lib.attributes('href')).toBe(LIBRARY_URL)
    expect(lib.attributes('target')).toBe('_blank')
    expect(w.find('[data-tid="menu-app"]').text()).toContain('QR')
    expect(w.find('[data-tid="menu-help"]').text()).toContain('Help centre')
    expect(w.find('[data-tid="account-keys"]').text()).toContain('Keyboard shortcuts')
    w.destroy()
  })
})

describe('signed in menu (frame 2.9)', () => {
  it('shows the header card, no lock on the Printers rows, and both sign-out rows', () => {
    signIn(null)
    const w = open()
    const card = w.find('[data-tid="account-card"]')
    expect(card.text()).toContain('Sample Person')
    expect(card.text()).toContain('sample@example.test')
    expect(card.find('[data-tid="account-open"]').text()).toContain('Manage your MUON3D account')
    const manage = card.find('[data-tid="account-open"]')
    expect(manage.element.tagName).toBe('A')
    expect(manage.attributes('href')).toBe('https://accounts.muon3d.com/account')
    expect(manage.attributes('target')).toBe('_blank')
    expect(manage.attributes('rel')).toContain('noopener')
    expect(w.find('[data-tid="menu-lock"]').exists()).toBe(false)
    expect(w.find('[data-tid="account-sign-out"]').text()).toBe('Sign out')
    expect(w.find('[data-tid="account-forget-device"]').text()).toBe('Sign out and forget this device')
    expect(w.find('[data-tid="menu-library"]').attributes('href')).toBe(LIBRARY_URL)
    w.destroy()
  })

  it('has no in-app Library row any more', () => {
    signIn(null)
    const w = open()
    expect(w.find('[data-tid="account-library"]').exists()).toBe(false)
    expect(w.html()).not.toMatch(/(to|href)="\/library/)
    w.destroy()
  })

  it('gives an admin Admin (Control\'s own /admin) and Fleet (a new tab), and no Observability while its flag is off', () => {
    signIn('admin')
    const w = open()
    expect(w.find('[data-tid="account-staff-group"]').text()).toBe('Muon3D staff')
    expect(w.find('[data-tid="account-admin"]').exists()).toBe(true)
    expect(w.find('[data-tid="account-fleet"]').exists()).toBe(true)
    const fleet = w.find('[data-tid="account-fleet"]')
    expect(fleet.attributes('href')).toBe('https://fleet.muon3d.com')
    expect(fleet.attributes('target')).toBe('_blank')
    expect(fleet.attributes('rel')).toContain('noopener')
    expect(w.find('[data-tid="account-admin"]').attributes('target')).toBeUndefined()
    expect(w.find('[data-tid="account-observability"]').exists()).toBe(false)
    w.destroy()
  })

  it('with the link flags on, Admin and Observability are external links in a new tab', () => {
    vi.stubEnv('VITE_CONTROL_OBSERVABILITY_LINK', 'true')
    vi.stubEnv('VITE_CONTROL_ADMIN_SITE_LINK', 'true')
    signIn('admin')
    const w = open()
    for (const [tid, host] of [['account-admin', 'admin.muon3d.com'], ['account-fleet', 'fleet.muon3d.com'], ['account-observability', 'observe.muon3d.com']]) {
      const a = w.find(`[data-tid="${tid}"]`)
      expect(a.attributes('href')).toBe(`https://${host}`)
      expect(a.attributes('target')).toBe('_blank')
      expect(a.attributes('rel')).toContain('noopener')
    }
    w.destroy()
    vi.unstubAllEnvs()
  })

  it('a moderator, a plain account and an unknown or still-loading role get none of Fleet or Observability, absent from the DOM', () => {
    vi.stubEnv('VITE_CONTROL_OBSERVABILITY_LINK', 'true')
    for (const role of ['moderator', undefined, null, 'owner', true]) {
      signIn(role)
      const w = open()
      expect(w.find('[data-tid="account-fleet"]').exists()).toBe(false)
      expect(w.find('[data-tid="account-observability"]').exists()).toBe(false)
      if (role !== 'moderator') expect(w.find('[data-tid="account-admin"]').exists()).toBe(false)
      w.destroy()
    }
    vi.unstubAllEnvs()
  })

  it('gives a moderator Admin only, and anyone else no group', () => {
    signIn('moderator')
    let w = open()
    expect(w.find('[data-tid="account-admin"]').exists()).toBe(true)
    expect(w.find('[data-tid="account-observability"]').exists()).toBe(false)
    w.destroy()
    for (const bad of [undefined, null, 'staff', true]) {
      signIn(bad)
      w = open()
      expect(w.find('[data-tid="account-staff-group"]').exists()).toBe(false)
      expect(w.find('[data-tid="account-observability"]').exists()).toBe(false)
      w.destroy()
    }
  })
})

describe('storyboard menu rows', () => {
  it.each([false, true])('keeps the storyboard order (signed in: %s)', signedIn => {
    if (signedIn) signIn()
    const w = open()
    const sections = w.find('[data-tid="account-menu-sections"]')
    expect(sections.findAll('[data-tid][role="menuitem"], [data-tid="menu-theme"]').wrappers.map(row => row.attributes('data-tid'))).toEqual([
      'menu-theme', 'menu-language', 'menu-share', ...(signedIn ? ['menu-remote'] : []),
      'menu-library', 'menu-app', 'menu-help', 'menu-whatsnew', 'account-keys'
    ])
    for (const id of ['menu-units', 'menu-slicer', 'menu-report']) {
      expect(sections.find(`[data-tid="${id}"]`).exists(), id).toBe(false)
    }
    expect(sections.findAll('.acct-menu__caps').wrappers.map(c => c.text())).toEqual(['Printers', 'Apps', 'Help'])
    w.destroy()
  })

  it.each([
    ['menu-language', 'Language', '/settings#general'],
    ['menu-whatsnew', "What's new", '/settings#versions']
  ])('%s navigates to its destination and closes the menu', async (id, label, destination) => {
    Vue.use(VueRouter)
    const router = new VueRouter({ mode: 'abstract' })
    const w = open({ router })
    const row = w.find(`[data-tid="${id}"]`)
    expect(row.text()).toContain(label)
    expect(row.attributes('href')).toBe(destination)
    await row.trigger('click')
    expect(router.currentRoute.fullPath).toBe(destination)
    expect(w.findComponent(AccountMenuSections).emitted('close')).toEqual([[]])
    w.destroy()
  })
})

describe('the Theme pill', () => {
  it('has Light, Dark and Auto, and marks the saved mode', () => {
    expect(THEME_CHOICES.map(c => c.label)).toEqual(['Light', 'Dark', 'Auto'])
    const w = open({ mode: 'auto' })
    expect(w.find('[data-tid="menu-theme-auto"]').attributes('aria-checked')).toBe('true')
    expect(w.find('[data-tid="menu-theme-dark"]').attributes('aria-checked')).toBe('false')
    w.destroy()
  })

  it('is one tab stop, and the arrow keys move the choice', async () => {
    const w = open({ mode: 'dark' })
    expect(w.findAll('[role="radio"]').wrappers.map(r => r.attributes('tabindex'))).toEqual(['-1', '0', '-1'])
    await w.find('[data-tid="menu-theme-dark"]').trigger('keydown', { key: 'ArrowRight' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'auto' })
    await w.find('[data-tid="menu-theme-dark"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'light' })
    w.destroy()
  })

  it('does not close the menu on a click inside it (KAN-9887); rows close it themselves', () => {
    const w = open()
    expect(w.find('.v-menu-stub').attributes('data-close-on-content')).toBe('false')
    signIn()
    const signed = open()
    expect(signed.find('.v-menu-stub').attributes('data-close-on-content')).toBe('false')
    signed.destroy()
    w.destroy()
  })

  it('saves the choice through the same appearance action as Account > Appearance', async () => {
    const w = open()
    await w.find('[data-tid="menu-theme-light"]').trigger('click')
    expect(dispatch).toHaveBeenCalledWith('config/setAppearance', { mode: 'light' })
    w.destroy()
  })
})

describe('menu model', () => {
  it('labels the saved language', () => {
    expect(languageLabel('en')).toBe('English')
    expect(languageLabel('default')).toBe('Same as this device')
  })
  it('keeps the sections component importable on its own', () => {
    expect(AccountMenuSections).toBeTruthy()
  })
})

describe('Remote access for the selected printer', () => {
  const endpointId = 'selected-printer'
  const selected = { id: endpointId, online: true, shared: false }
  const remote = '[data-tid="menu-remote"]'

  it('omits the row when signed out even if a printer record is present', () => {
    cloud.state.printers = [selected]
    const w = open({ endpointId })
    expect(w.find(remote).exists()).toBe(false)
    w.destroy()
  })

  it('asks for an owner share when the selected printer is outside the account', () => {
    signIn()
    cloud.state.printers = [{ ...selected, id: 'different-printer' }]
    const w = open({ endpointId })
    const row = w.find(remote)
    expect(row.text()).toContain('Not available')
    expect(row.text()).toContain('Ask the owner to share it.')
    expect(row.attributes('aria-disabled')).toBe('true')
    expect(row.element.tagName).toBe('SPAN')
    w.destroy()
  })

  it('shows reachability and links the owner to the existing access settings', async () => {
    signIn()
    cloud.state.printers = [selected]
    const w = open({ endpointId })
    const row = w.find(remote)
    expect(row.text()).toContain('Reachable')
    expect(row.element.tagName).toBe('A')
    cloud.state.printers = [{ ...selected, online: false }]
    await Vue.nextTick()
    expect(row.text()).toContain('Currently unreachable')
    expect(row.element.tagName).toBe('A')
    w.destroy()
  })

  it('shows reachability read-only for a shared operator', () => {
    signIn()
    cloud.state.printers = [{ ...selected, shared: true, role: 'operator' }]
    const w = open({ endpointId })
    const row = w.find(remote)
    expect(row.text()).toContain('Reachable')
    expect(row.attributes('aria-disabled')).toBe('true')
    expect(row.element.tagName).toBe('SPAN')
    w.destroy()
  })
})
