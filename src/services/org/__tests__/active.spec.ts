import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceAccount, SIGNED_OUT } from '@/services/muon-cloud/account-events'
import { loadActiveOrg, orgState, setActiveOrg } from '../active'
import { orgApi } from '../api'
import type { Org, OrgBrief } from '../types'

vi.mock('../api', () => ({ orgApi: { listOrgs: vi.fn(), getOrg: vi.fn() } }))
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
  announceAccount({ signedIn: true, id: 'test-account', name: 'Example' })
  vi.mocked(orgApi.listOrgs).mockResolvedValue({ items: [first, second] })
  vi.mocked(orgApi.getOrg).mockImplementation(async id => ({ id } as Org))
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
