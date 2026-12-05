import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceAccount, confirmToken, identityOf, SIGNED_OUT } from '@/services/muon-cloud/account-events'
import { setCloudBaseUrl, storeToken } from '@/services/muon-cloud/api'
import { orgApi } from '../api'

const origin = 'https://control.muon3d.com'
const fetchMock = vi.fn<[input: RequestInfo | URL, init?: RequestInit], Promise<Response>>()
const bearer = 'unit-test-credential'
const org = 'org/selected'
const root = '/v1/orgs/org%2Fselected'

beforeEach(() => {
  localStorage.clear()
  vi.stubEnv('VITE_CONTROL_ORG', 'true')
  vi.stubGlobal('location', new URL(origin))
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset().mockImplementation(async () => new Response('{}'))
  storeToken(bearer)
  confirmToken(bearer)
  announceAccount(identityOf({ id: 'account-a' }))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  storeToken(null)
  confirmToken(null)
  announceAccount(SIGNED_OUT)
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('organisation API', () => {
  it('problem document parsed into code, title, request_id', async () => {
    const problem = {
      type: 'about:blank',
      code: 'console.org.forbidden',
      title: "Your role in this organisation can't do that.",
      status: 403,
      request_id: 'request-42'
    }
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(problem), {
      status: 403,
      headers: { 'content-type': 'application/problem+json' }
    }))
    await expect(orgApi.getOrg(org)).rejects.toMatchObject({
      code: problem.code,
      title: problem.title,
      status: problem.status,
      request_id: problem.request_id
    })
  })

  it('blocks org requests until the account switch is confirmed', async () => {
    const next = 'other-unit-test-credential'
    // localStorage is shared and may already contain the next token before /me confirms it.
    storeToken(next)
    await expect(orgApi.listOrgs()).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).not.toHaveBeenCalled()

    confirmToken(next)
    announceAccount(identityOf({ id: 'account-b' }))
    await orgApi.listOrgs()
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization') === `Bearer ${next}`).toBe(true)
  })

  it('does not retry an in-flight request under a different account', async () => {
    fetchMock.mockImplementationOnce(async () => {
      const next = 'other-unit-test-credential'
      storeToken(next)
      confirmToken(next)
      announceAccount(identityOf({ id: 'account-b' }))
      return new Response('{}', { status: 401 })
    })

    await expect(orgApi.listOrgs()).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('authenticates org requests when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Storage blocked', 'SecurityError') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Storage blocked', 'SecurityError') })
    const inMemory = 'in-memory-unit-test-credential'
    storeToken(inMemory)
    confirmToken(inMemory)

    await orgApi.listOrgs()
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization') === `Bearer ${inMemory}`).toBe(true)
  })

  it('authenticates org requests when localStorage rejects writes', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Storage full', 'QuotaExceededError') })
    const inMemory = 'in-memory-unit-test-credential'
    storeToken(inMemory)
    confirmToken(inMemory)

    await orgApi.listOrgs()
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization') === `Bearer ${inMemory}`).toBe(true)
  })

  function hangUntilAborted () {
    fetchMock.mockImplementationOnce((_input, options) => new Promise((_resolve, reject) => {
      const signal = options?.signal
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    }))
  }

  it('abort signal passed', async () => {
    for (const call of [
      (signal: AbortSignal) => orgApi.listMembers(org, {}, signal),
      (signal: AbortSignal) => orgApi.search(org, 'Sam', signal)
    ]) {
      const controller = new AbortController()
      hangUntilAborted()
      const request = call(controller.signal)
      controller.abort()
      await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('times out even when the caller passes an AbortSignal', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    hangUntilAborted()
    const request = orgApi.listMembers(org, {}, controller.signal)
    const rejected = expect(request).rejects.toMatchObject({ status: 0 })
    await vi.advanceTimersByTimeAsync(12_000)
    // End the mock request if the timeout was lost so this assertion can report why it failed.
    controller.abort()
    await rejected
  })

  it('org id in path', async () => {
    const query = { scope: 'group' as const, id: 'group' }
    const cases: Record<keyof typeof orgApi, [string, string, () => Promise<unknown>]> = {
      listOrgs: ['GET', '/v1/orgs', () => orgApi.listOrgs()],
      createOrg: ['POST', '/v1/orgs', () => orgApi.createOrg({ name: 'Workshop', type: 'lab', time_zone: 'Europe/London' })],
      getOrg: ['GET', root, () => orgApi.getOrg(org)],
      updateOrg: ['PATCH', root, () => orgApi.updateOrg(org, { name: 'Workshop' })],
      deleteOrg: ['DELETE', root, () => orgApi.deleteOrg(org, { confirm_name: 'Workshop' })],
      leaveOrg: ['POST', `${root}/leave`, () => orgApi.leaveOrg(org)],
      addDomain: ['POST', `${root}/domains`, () => orgApi.addDomain(org, { domain: 'example.com' })],
      verifyDomain: ['POST', `${root}/domains/example.com/verify`, () => orgApi.verifyDomain(org, 'example.com')],
      removeDomain: ['DELETE', `${root}/domains/example.com`, () => orgApi.removeDomain(org, 'example.com')],
      listMembers: ['GET', `${root}/members?signin=none,totp&limit=1`, () => orgApi.listMembers(org, { signin: ['none', 'totp'], limit: 1 })],
      getMember: ['GET', `${root}/members/acct%2F1`, () => orgApi.getMember(org, 'acct/1')],
      updateMember: ['PATCH', `${root}/members/account`, () => orgApi.updateMember(org, 'account', { role_id: 'rol_teacher' })],
      addMemberGroup: ['POST', `${root}/members/account/groups`, () => orgApi.addMemberGroup(org, 'account', { group_id: 'group' })],
      removeMemberGroup: ['DELETE', `${root}/members/account/groups/group`, () => orgApi.removeMemberGroup(org, 'account', 'group')],
      removeMember: ['DELETE', `${root}/members/account`, () => orgApi.removeMember(org, 'account')],
      bulkMembers: ['POST', `${root}/members/bulk`, () => orgApi.bulkMembers(org, { account_ids: ['account'], action: 'restore' })],
      remindMember: ['POST', `${root}/members/account/reminder`, () => orgApi.remindMember(org, 'account')],
      exportMembersCsv: ['GET', `${root}/members/export.csv`, () => orgApi.exportMembersCsv(org)],
      listWaiting: ['GET', `${root}/members/waiting`, () => orgApi.listWaiting(org)],
      approveWaiting: ['POST', `${root}/members/waiting/account/approve`, () => orgApi.approveWaiting(org, 'account', {})],
      declineWaiting: ['POST', `${root}/members/waiting/account/decline`, () => orgApi.declineWaiting(org, 'account')],
      approveWaitingRule: ['POST', `${root}/members/waiting/approve-rule`, () => orgApi.approveWaitingRule(org, { rule_id: 'rule' })],
      listInvites: ['GET', `${root}/invites`, () => orgApi.listInvites(org)],
      createInvite: ['POST', `${root}/invites`, () => orgApi.createInvite(org, { kind: 'email', emails: ['test@example.com'], role_id: 'rol_member' })],
      updateInvite: ['PATCH', `${root}/invites/invite`, () => orgApi.updateInvite(org, 'invite', { name: 'Invite' })],
      resendInvite: ['POST', `${root}/invites/invite/resend`, () => orgApi.resendInvite(org, 'invite')],
      revokeInvite: ['POST', `${root}/invites/invite/revoke`, () => orgApi.revokeInvite(org, 'invite')],
      getInvite: ['GET', '/v1/org-invites/code%2F1', () => orgApi.getInvite('code/1')],
      acceptInvite: ['POST', '/v1/org-invites/code/accept', () => orgApi.acceptInvite('code')],
      declineInvite: ['POST', '/v1/org-invites/code/decline', () => orgApi.declineInvite('code')],
      listMyInvites: ['GET', '/v1/me/org-invites', () => orgApi.listMyInvites()],
      listRules: ['GET', `${root}/enrolment-rules`, () => orgApi.listRules(org)],
      createRule: ['POST', `${root}/enrolment-rules`, () => orgApi.createRule(org, { kind: 'email_domain', value: 'example.com', default_role_id: 'role', needs_approval: false })],
      updateRule: ['PATCH', `${root}/enrolment-rules/rule`, () => orgApi.updateRule(org, 'rule', { needs_approval: true })],
      deleteRule: ['DELETE', `${root}/enrolment-rules/rule`, () => orgApi.deleteRule(org, 'rule')],
      orderRules: ['PUT', `${root}/enrolment-rules/order`, () => orgApi.orderRules(org, { ids: ['rule'] })],
      testRule: ['POST', `${root}/enrolment-rules/test`, () => orgApi.testRule(org, { email: 'test@example.com' })],
      listRoles: ['GET', `${root}/roles`, () => orgApi.listRoles(org)],
      createRole: ['POST', `${root}/roles`, () => orgApi.createRole(org, { name: 'Role', description: '', based_on: 'rol_viewer', permissions: { print: 'none', upload: 'none', control: 'none', settings: 'none', share: 'none', manage_members: 'none', billing: 'none' } })],
      updateRole: ['PATCH', `${root}/roles/role`, () => orgApi.updateRole(org, 'role', { name: 'Role' })],
      deleteRole: ['DELETE', `${root}/roles/role`, () => orgApi.deleteRole(org, 'role')],
      getPolicy: ['GET', `${root}/policy`, () => orgApi.getPolicy(org)],
      updatePolicy: ['PUT', `${root}/policy`, () => orgApi.updatePolicy(org, { member_can_edit: ['name'], require_2fa: true, require_passkey: false })],
      listGroups: ['GET', `${root}/groups`, () => orgApi.listGroups(org)],
      createGroup: ['POST', `${root}/groups`, () => orgApi.createGroup(org, { name: 'Group' })],
      updateGroup: ['PATCH', `${root}/groups/group`, () => orgApi.updateGroup(org, 'group', { name: 'Group' })],
      deleteGroup: ['DELETE', `${root}/groups/group`, () => orgApi.deleteGroup(org, 'group')],
      setGroupPrinters: ['PUT', `${root}/groups/group/printers`, () => orgApi.setGroupPrinters(org, 'group', { printer_ids: ['printer'] })],
      addGroupPeople: ['POST', `${root}/groups/group/people`, () => orgApi.addGroupPeople(org, 'group', { account_ids: ['account'] })],
      removeGroupPerson: ['DELETE', `${root}/groups/group/people/account`, () => orgApi.removeGroupPerson(org, 'group', 'account')],
      listPrinters: ['GET', `${root}/printers`, () => orgApi.listPrinters(org)],
      addPrinter: ['POST', `${root}/printers`, () => orgApi.addPrinter(org, { printer_id: 'printer' })],
      removePrinter: ['DELETE', `${root}/printers/printer`, () => orgApi.removePrinter(org, 'printer')],
      getPrintRules: ['GET', `${root}/printers/printer/print-rules`, () => orgApi.getPrintRules(org, 'printer')],
      getSettings: ['GET', `${root}/settings?scope=group&id=group`, () => orgApi.getSettings(org, query)],
      setSetting: ['PUT', `${root}/settings`, () => orgApi.setSetting(org, { ...query, key: 'update_policy', value: 'ask' })],
      resetSettings: ['DELETE', `${root}/settings?scope=group&id=group&key=update_policy`, () => orgApi.resetSettings(org, { ...query, key: 'update_policy' })],
      getNetworking: ['GET', `${root}/networking`, () => orgApi.getNetworking(org)],
      updateNetworking: ['PUT', `${root}/networking`, () => orgApi.updateNetworking(org, { allowed_networks: [], proxy: null, lan_only: false })],
      getSummary: ['GET', `${root}/summary`, () => orgApi.getSummary(org)],
      search: ['GET', `${root}/search?q=Sam%20%26%20Jo`, () => orgApi.search(org, 'Sam & Jo')],
      listSavedViews: ['GET', `${root}/saved-views?kind=members`, () => orgApi.listSavedViews(org, 'members')],
      createSavedView: ['POST', `${root}/saved-views`, () => orgApi.createSavedView(org, { name: 'View', kind: 'members', query: 'status=active' })],
      updateSavedView: ['PUT', `${root}/saved-views/view`, () => orgApi.updateSavedView(org, 'view', { name: 'View' })],
      deleteSavedView: ['DELETE', `${root}/saved-views/view`, () => orgApi.deleteSavedView(org, 'view')],
      listAudit: ['GET', `${root}/audit?result=done,held&limit=20`, () => orgApi.listAudit(org, { result: ['done', 'held'], limit: 20 })],
      exportAuditCsv: ['GET', `${root}/audit/export.csv`, () => orgApi.exportAuditCsv(org)],
      exportAuditJson: ['GET', `${root}/audit/export.json`, () => orgApi.exportAuditJson(org)]
    }

    for (const [name, [method, path, call]] of Object.entries(cases)) {
      fetchMock.mockClear()
      await call()
      expect(fetchMock, name).toHaveBeenCalledTimes(1)
      const [[url, options]] = fetchMock.mock.calls
      expect(url, name).toBe(origin + path)
      expect(options?.method, name).toBe(method)
      expect(new Headers(options?.headers).get('authorization') === `Bearer ${bearer}`, name).toBe(true)
    }
  })

  it('keeps credentials on the console origin', async () => {
    setCloudBaseUrl('https://other.example')
    await orgApi.listOrgs()
    expect(fetchMock.mock.calls[0]?.[0]).toBe(origin + '/v1/orgs')
    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe('error')

    fetchMock.mockClear()
    vi.stubGlobal('location', new URL('https://other.example'))
    await expect(orgApi.listOrgs()).rejects.toMatchObject({ status: 0 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('passes the export stream and truncation header to the caller', async () => {
    fetchMock.mockResolvedValueOnce(new Response('at,actor\n', { headers: { 'X-Muon-Truncated': '1' } }))
    const stream = await orgApi.exportAuditCsv(org)
    expect(stream.headers.get('X-Muon-Truncated')).toBe('1')
    expect(await stream.text()).toBe('at,actor\n')
  })
})
