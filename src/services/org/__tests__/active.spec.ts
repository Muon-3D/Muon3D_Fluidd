import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceAccount, SIGNED_OUT } from '@/services/muon-cloud/account-events'
import { loadActiveOrg, orgState, resetTabOrg, setActiveOrg, switchOrg } from '../active'
import { orgApi } from '../api'
import { CloudError } from '@/services/muon-cloud/api'
import type { Org, OrgBrief } from '../types'

vi.mock('../api', () => ({ orgApi: { listOrgs: vi.fn(), getOrg: vi.fn(), setDefaultOrg: vi.fn() } }))
vi.mock('@/services/flags', () => ({
  orgConsoleEnabled: () => true,
  fleetOwnerEnabled: () => false
}))

const key = 'muon3d.org.active'
/** What is stored: the org and the account that chose it. */
const saved = (org: string, account = 'test-account') => JSON.stringify({ account, org })
const first: OrgBrief = { id: 'org_first', name: 'First', type: 'lab', my_role: { id: 'rol_owner', label: 'Owner' }, console_access: true }
const second: OrgBrief = { ...first, id: 'org_second', name: 'Second' }

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  announceAccount({ signedIn: true, id: 'test-account', name: 'Example' })
  vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second] })
  vi.mocked(orgApi.getOrg).mockImplementation(async id => ({ id } as Org))
  vi.mocked(orgApi.setDefaultOrg).mockImplementation(async id => ({ ok: true, org_id: id }))
})

afterEach(() => {
  announceAccount(SIGNED_OUT)
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('active organisation', () => {
  it('restores saved active org', async () => {
    localStorage.setItem(key, saved(second.id))
    await Promise.all([loadActiveOrg(), loadActiveOrg()])
    await loadActiveOrg()
    expect(orgApi.listOrgs).toHaveBeenCalledTimes(1)
    expect(orgState.active).toBe(second.id)
    expect(orgState.org?.id).toBe(second.id)
    expect(orgState.loading).toBe(false)
    expect(orgState.error).toBeNull()
  })

  it('falls back to first org', async () => {
    localStorage.setItem(key, saved('org_gone'))
    await loadActiveOrg()
    expect(orgState.active).toBe(first.id)
    expect(localStorage.getItem(key)).toBe(saved(first.id))
    await setActiveOrg(second.id)
    expect(orgState.active).toBe(second.id)
    expect(orgState.org?.id).toBe(second.id)
    expect(localStorage.getItem(key)).toBe(saved(second.id))
    expect(orgApi.listOrgs).toHaveBeenCalledTimes(1)
  })

  it('storage throwing does not break', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage blocked') })
    await loadActiveOrg()
    expect(orgState.active).toBe(first.id)
    await setActiveOrg(second.id)
    expect(orgState.org?.id).toBe(second.id)
    expect(orgState.error).toBeNull()
    vi.restoreAllMocks()
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('forgets the org in memory on sign-out, but keeps the saved choice for its own account', async () => {
    await loadActiveOrg()
    expect(orgState.active).toBe(first.id)
    await setActiveOrg(second.id)
    announceAccount(SIGNED_OUT)
    expect(orgState.active).toBeNull()
    expect(orgState.org).toBeNull()
    expect(localStorage.getItem(key)).toBe(saved(second.id))
  })

  it('a different account signing in after sign-out gets no inherited org', async () => {
    await loadActiveOrg()
    await setActiveOrg(second.id)
    announceAccount(SIGNED_OUT)
    announceAccount({ signedIn: true, id: 'account-two', name: 'Two' })
    await loadActiveOrg()
    // B's saved org is none: the first org, not A's second.
    expect(orgState.active).toBe(first.id)
    expect(localStorage.getItem(key)).toBe(saved(first.id, 'account-two'))
  })

  it('a different account is not given the previous org when the sign-out was never heard', async () => {
    localStorage.setItem(key, saved(second.id, 'account-one'))
    announceAccount({ signedIn: true, id: 'account-two', name: 'Two' })
    await loadActiveOrg()
    expect(orgState.active).toBe(first.id)
  })

  it('the same account signing in again gets its org back', async () => {
    await loadActiveOrg()
    await setActiveOrg(second.id)
    announceAccount(SIGNED_OUT)
    announceAccount({ signedIn: true, id: 'test-account', name: 'Example' })
    await loadActiveOrg()
    expect(orgState.active).toBe(second.id)
    expect(orgState.org?.id).toBe(second.id)
  })

  it('ignores an old plain-string value and any malformed one', async () => {
    for (const raw of [second.id, 'null', '{"account":"test-account"}', '[1]', '{"account":"test-account","org":5}', '{']) {
      localStorage.setItem(key, raw)
      announceAccount(SIGNED_OUT)
      announceAccount({ signedIn: true, id: 'test-account', name: 'Example' })
      await loadActiveOrg()
      expect(orgState.active).toBe(first.id)
    }
  })

  it('drops in-flight results when the account changes', async () => {
    let finish!: (result: { items: OrgBrief[] }) => void
    vi.mocked(orgApi.listOrgs).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const pending = loadActiveOrg()
    announceAccount({ signedIn: true, id: 'other-account', name: 'Other' })
    vi.mocked(orgApi.listOrgs).mockResolvedValueOnce({ items: [second] })
    await loadActiveOrg()
    finish({ items: [first] })
    await pending
    expect(orgState.active).toBe(second.id)
    expect(orgState.orgs.map(org => org.id)).toEqual([second.id])
  })

  it('keeps the saved active org across a reload and the first sign-in as the same account', async () => {
    localStorage.setItem(key, saved(second.id))
    // A reload: a fresh module that has captured the signed-out state, then the real sign-in.
    vi.resetModules()
    const events = await import('@/services/muon-cloud/account-events')
    events.announceAccount(events.SIGNED_OUT)
    const fresh = await import('../active')
    events.announceAccount({ signedIn: true, id: 'test-account', name: 'Example' })
    expect(localStorage.getItem(key)).toBe(saved(second.id))
    await fresh.loadActiveOrg()
    expect(fresh.orgState.active).toBe(second.id)
    expect(localStorage.getItem(key)).toBe(saved(second.id))
    // A real account switch after that forgets it in memory and does not hand it to the next account.
    events.announceAccount({ signedIn: true, id: 'account-two', name: 'Two' })
    expect(fresh.orgState.active).toBeNull()
    await fresh.loadActiveOrg()
    expect(fresh.orgState.active).toBe(first.id)
  })
})

describe('active organisation: server default, tab override, switching (KAN-9602)', () => {
  const tabKey = 'muon3d.org.tab'
  const tab = (org: string, account = 'test-account') => JSON.stringify({ account, org })
  const refused = (status: number, code?: string) => new CloudError('refused', status, code)

  it('opens the org the console saved as the default, ahead of the last choice on this device', async () => {
    localStorage.setItem(key, saved(first.id))
    vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second], default_org: second.id })
    await loadActiveOrg()
    expect(orgState.active).toBe(second.id)
    expect(orgState.defaultOrg).toBe(second.id)
    expect(orgState.tab).toBeNull()
  })

  it('this tab override beats the server default and is not written back', async () => {
    sessionStorage.setItem(tabKey, tab(first.id))
    vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second], default_org: second.id })
    await loadActiveOrg()
    expect(orgState.active).toBe(first.id)
    expect(orgState.tab).toBe(first.id)
    expect(orgApi.setDefaultOrg).not.toHaveBeenCalled()
  })

  it('ignores an override for an org the account is not in, and one set by another account', async () => {
    sessionStorage.setItem(tabKey, tab('org_foreign'))
    vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second], default_org: second.id })
    await loadActiveOrg()
    expect(orgState.active).toBe(second.id)
    expect(orgState.tab).toBeNull()
    expect(sessionStorage.getItem(tabKey)).toBeNull()
  })

  it('reads ?org= from the URL as a tab override', async () => {
    window.history.replaceState(null, '', `/?org=${second.id}`)
    try {
      vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second], default_org: first.id })
      await loadActiveOrg()
      expect(orgState.active).toBe(second.id)
      expect(orgState.tab).toBe(second.id)
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('switching saves the default with a PUT, keeps the local copy and clears the tab override', async () => {
    sessionStorage.setItem(tabKey, tab(first.id))
    await loadActiveOrg()
    await switchOrg(second.id)
    expect(orgApi.setDefaultOrg).toHaveBeenCalledWith(second.id)
    expect(orgState.active).toBe(second.id)
    expect(orgState.defaultOrg).toBe(second.id)
    expect(orgState.tab).toBeNull()
    expect(localStorage.getItem(key)).toBe(saved(second.id))
    expect(sessionStorage.getItem(tabKey)).toBeNull()
  })

  it('"this tab only" never calls the server', async () => {
    await loadActiveOrg()
    await switchOrg(second.id, { tabOnly: true })
    expect(orgApi.setDefaultOrg).not.toHaveBeenCalled()
    expect(orgState.active).toBe(second.id)
    expect(orgState.tab).toBe(second.id)
    expect(sessionStorage.getItem(tabKey)).toBe(tab(second.id))
    await resetTabOrg()
    expect(orgState.tab).toBeNull()
    expect(orgState.active).toBe(first.id)
    expect(sessionStorage.getItem(tabKey)).toBeNull()
  })

  it('a refused save puts the previous org back and throws', async () => {
    await loadActiveOrg()
    vi.mocked(orgApi.setDefaultOrg).mockRejectedValue(refused(500))
    await expect(switchOrg(second.id)).rejects.toMatchObject({ status: 500 })
    expect(orgState.active).toBe(first.id)
    expect(orgState.org?.id).toBe(first.id)
    expect(localStorage.getItem(key)).toBe(saved(first.id))
  })

  it('keeps the old behaviour when the console has no /v1/me/active-org yet (404)', async () => {
    await loadActiveOrg()
    vi.mocked(orgApi.setDefaultOrg).mockRejectedValue(refused(404))
    await switchOrg(second.id)
    expect(orgState.active).toBe(second.id)
    expect(localStorage.getItem(key)).toBe(saved(second.id))
    // The next load, with no default from the console, restores the device's choice as before.
    vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second] })
    const again = await import('../active')
    expect(again.orgState.defaultOrg).toBe(null)
  })

  it('a 404 unknown_org is a refusal, not a missing route', async () => {
    await loadActiveOrg()
    vi.mocked(orgApi.setDefaultOrg).mockRejectedValue(refused(404, 'unknown_org'))
    await expect(switchOrg(second.id)).rejects.toMatchObject({ code: 'unknown_org' })
    expect(orgState.active).toBe(first.id)
  })

  it('skips a suspended org when opening and refuses to switch to it', async () => {
    const suspended = { ...first, status: 'suspended' as const }
    vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [suspended, second], default_org: suspended.id })
    await loadActiveOrg()
    expect(orgState.active).toBe(second.id)
    await switchOrg(suspended.id)
    expect(orgApi.setDefaultOrg).not.toHaveBeenCalled()
    expect(orgState.active).toBe(second.id)
  })

  it('an account change forgets the default and the tab override', async () => {
    sessionStorage.setItem(tabKey, tab(first.id))
    vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second], default_org: second.id })
    await loadActiveOrg()
    announceAccount({ signedIn: true, id: 'account-two', name: 'Two' })
    expect(orgState.tab).toBeNull()
    expect(orgState.defaultOrg).toBeNull()
    expect(sessionStorage.getItem(tabKey)).toBeNull()
  })
})
