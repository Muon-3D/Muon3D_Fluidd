import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { computed, defineComponent, h, provide, ref } from 'vue'
import { ApiProblem, accountsApi, type AccountOrg } from '../services/account-api'
import { toastState } from '../ui/toast'
import AccountOrganisationsPage from '../views/account/AccountOrganisationsPage.vue'
import { ACCOUNT_PAGE_KEY, type AccountPageState } from '../views/account/page-state'
import { ACCOUNT_NAV_ITEMS } from '../views/account/nav'

vi.mock('../services/account-api', async () => {
  const actual = await vi.importActual<typeof import('../services/account-api')>('../services/account-api')
  return { ...actual, accountsApi: { orgs: vi.fn(), setDefaultOrg: vi.fn() } }
})

const org = (id: string, name: string, extra: Partial<AccountOrg> = {}): AccountOrg =>
  ({ id, name, my_role: { label: 'Teacher' }, ...extra })

function mountPage (me: unknown = { account: { id: 'a' } }) {
  const ctx = { me: ref(me), reloadKey: ref(0), writesDisabled: computed(() => false) } as unknown as AccountPageState
  const Host = defineComponent({
    name: 'OrgsTestHost',
    setup () {
      provide(ACCOUNT_PAGE_KEY, ctx)
      provide('acctWritesBlocked', ctx.writesDisabled)
      return () => h(AccountOrganisationsPage as ComponentOptions<Vue>)
    }
  })
  return mount(Host as unknown as ComponentOptions<Vue>)
}

const flush = () => new Promise(resolve => setTimeout(resolve))

beforeEach(() => {
  vi.mocked(accountsApi.orgs).mockReset()
  vi.mocked(accountsApi.setDefaultOrg).mockReset().mockResolvedValue({ ok: true, org_id: 'x' })
  toastState.items = []
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('accounts organisations page (KAN-9602)', () => {
  it('lists the organisations with role, joined date and the default tag', async () => {
    vi.mocked(accountsApi.orgs).mockResolvedValue({
      items: [org('org_a', 'Alpha School', { joined_at: '2026-03-02T10:00:00Z' }), org('org_b', 'Beta Lab', { my_role: { label: 'Admin' } })],
      default_org: 'org_a'
    })
    const w = mountPage()
    await flush()
    const rows = w.findAll('[data-tid="orgs-row"]')
    expect(rows).toHaveLength(2)
    expect(rows.at(0).text()).toContain('Alpha School')
    expect(rows.at(0).text()).toContain('Teacher · joined')
    expect(rows.at(0).find('[data-tid="orgs-default-tag"]').exists()).toBe(true)
    expect(rows.at(0).text()).not.toContain('Make default')
    expect(rows.at(1).text()).toContain('Make default')
    expect(w.find('[data-tid="orgs-open-org_b"]').attributes('href')).toBe('https://control.muon3d.com/?org=org_b')
  })

  it('Make default saves it and moves the tag', async () => {
    vi.mocked(accountsApi.orgs).mockResolvedValue({ items: [org('org_a', 'Alpha'), org('org_b', 'Beta')], default_org: 'org_a' })
    const w = mountPage()
    await flush()
    await w.find('[data-tid="orgs-make-default-org_b"]').trigger('click')
    await flush()
    expect(accountsApi.setDefaultOrg).toHaveBeenCalledWith('org_b')
    expect(w.findAll('[data-tid="orgs-row"]').at(1).find('[data-tid="orgs-default-tag"]').exists()).toBe(true)
    expect(toastState.items.at(-1)?.text).toBe('Beta is now your default.')
  })

  it('a refused save keeps the old default and says so', async () => {
    vi.mocked(accountsApi.orgs).mockResolvedValue({ items: [org('org_a', 'Alpha'), org('org_b', 'Beta')], default_org: 'org_a' })
    vi.mocked(accountsApi.setDefaultOrg).mockRejectedValue(new ApiProblem({ status: 500, code: 'unavailable', title: '', detail: '', request_id: null, ext: {}, retryAfterS: null }))
    const w = mountPage()
    await flush()
    await w.find('[data-tid="orgs-make-default-org_b"]').trigger('click')
    await flush()
    expect(w.findAll('[data-tid="orgs-row"]').at(0).find('[data-tid="orgs-default-tag"]').exists()).toBe(true)
    expect(toastState.items.at(-1)?.kind).toBe('error')
  })

  it('shows the empty state when there are none, or the console has no list route yet', async () => {
    vi.mocked(accountsApi.orgs).mockResolvedValue({ items: [], default_org: null })
    const empty = mountPage()
    await flush()
    expect(empty.find('[data-tid="orgs-empty"]').exists()).toBe(true)
    vi.mocked(accountsApi.orgs).mockResolvedValue(null)
    const w = mountPage()
    await flush()
    expect(w.find('[data-tid="orgs-empty"]').text()).toContain("You're not in an organisation yet")
  })

  it('falls back to the orgs on /v1/me when the list route is missing', async () => {
    vi.mocked(accountsApi.orgs).mockResolvedValue(null)
    const w = mountPage({ account: { id: 'a' }, orgs: [org('org_a', 'From me')] })
    await flush()
    expect(w.findAll('[data-tid="orgs-row"]')).toHaveLength(1)
  })

  it('has a nav item', () => {
    expect(ACCOUNT_NAV_ITEMS.some(item => item.id === 'organisations' && item.to === '/account/organisations')).toBe(true)
  })
})
