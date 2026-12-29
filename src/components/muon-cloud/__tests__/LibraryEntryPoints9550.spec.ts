/**
 * KAN-9550: Control has no link to its embedded /library page (the route itself stays, unlinked).
 * Behaviour is checked here where a component can mount; the command bar and the G B key are checked in
 * e2e/control/library-entry-points-9550.spec.ts, and these source guards keep them from coming back.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import CloudAccountMenu from '../CloudAccountMenu.vue'
import LinkTile from '@/components/widgets/overview/tiles/LinkTile.vue'
import LibrarySettings from '@/components/settings/LibrarySettings.vue'
import { overviewTiles } from '@/components/widgets/overview/registry'
import { LIBRARY_URL } from '@/services/suite/products'
import { libraryState, resetLibrary } from '@/services/library/store'

vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: { id: 'a', name: 'Sample Person', email: 'sample@example.test', created_at: 1 }, printers: [] } }))
vi.mock('@/services/muon-cloud/centralLogin', () => ({ centralLoginEnabled: () => false, consoleServesPage: () => false }))
vi.mock('@/services/account/state', () => ({ accountState: { approvals: [] }, loadApprovals: async () => {} }))
vi.mock('@/services/account/sign-out', () => ({ beginSignOut: vi.fn(), forgetThisDevice: vi.fn() }))
vi.mock('@/components/layout/AppUserMenu.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/settings/auth/UserPasswordDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../CloudAccountDialog.vue', () => ({ default: { template: '<div />' } }))

const src = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8')

describe('no link to the embedded Library', () => {
  it('a printer own page account menu has no "Your Library" row', () => {
    const w = shallowMount(CloudAccountMenu, {
      mocks: { $store: { state: { config: { apiUrl: 'http://x', uiSettings: { theme: { isDark: true }, general: {} } }, socket: { open: false } }, getters: { 'config/getDisplayName': 'M1', 'config/getInstances': [], 'auth/getCurrentUser': null } } },
      stubs: { 'v-menu': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' }, 'router-link': { template: '<a><slot /></a>' }, 'frame-icon': true }
    })
    expect(w.text()).not.toContain('Your Library')
    // Control's own page, not the Library's site, which the bar and the menu do link to (KAN-14887).
    expect(w.html()).not.toContain('href="/library')
    w.destroy()
  })

  it('the Print next tile opens the external Library, not /library', () => {
    const props = (overviewTiles.find(t => t.id === 'library') as any).props
    expect(props.page).toBeUndefined()
    expect(props.href).toBe(LIBRARY_URL)
    const w = shallowMount(LinkTile, { propsData: props, mocks: { $store: { state: {}, getters: {} } }, stubs: { 'tile-shell': { template: '<div><slot /></div>' }, 'router-link': { template: '<a data-tid="route-link"><slot /></a>' } } })
    expect(w.find('[data-tid="route-link"]').exists()).toBe(false)
    expect(w.find('[data-tid="link-tile-go"]').attributes('href')).toBe(LIBRARY_URL)
    w.destroy()
  })

  it('Library settings has no link to /library', () => {
    resetLibrary('fixture')
    Object.assign(libraryState, { checked: true, enabled: true, usedBytes: 1, quotaBytes: 5, preferences: { autosave: false, ask: true, save_from_print_check: true, updated_at: null } })
    const w = mount(LibrarySettings, { stubs: { 'frame-icon': true, 'cloud-account-dialog': true, 'router-link': { props: ['to'], template: '<a :data-to="to"><slot /></a>' } } })
    expect(w.findAll('a').wrappers.map(a => a.attributes('data-to'))).not.toContain('/library')
    expect(w.text()).not.toContain('Open your Library')
    w.destroy()
  })

  it('the command bar, the G B key and the shortcuts sheet no longer carry it', () => {
    expect(src('components/layout/CommandBar.vue')).not.toMatch(/go-library|LIBRARY_KEY|go\('\/library'\)/)
    expect(src('App.vue')).not.toMatch(/LIBRARY_KEY|to = '\/library'/)
    expect(src('components/common/KeyboardShortcutsDialog.vue')).not.toContain("'G', 'B'")
  })
})
