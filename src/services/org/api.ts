import { fleetOwnerEnabled, orgConsoleEnabled } from '@/services/flags'
import { confirmedAccountId } from '@/services/muon-cloud/account-events'
import {
  CloudError, INSECURE_ORIGIN_MESSAGE, cloudBaseUrl, refreshOutcome, sessionRefused, storedToken
} from '@/services/muon-cloud/api'
import { deletionRevision, observeDeletion } from '@/services/muon-cloud/deletion'
import { noteCloudReached, noteCloudUnreachable } from '@/services/muon-cloud/outage'
import type {
  AccountInvite, ApproveWaiting, AuditEntry, Audited, AuditQuery, BulkMembers, BulkResult, CreateOrg,
  CreateRole, CreateRule, Domain, EmailInvite, EmailInviteResult, Group, GroupQuery, Invite, InvitePreview,
  Items, Key, LinkInvite, Member, MemberQuery, Networking, Org, OrgBrief, OrgPrinter, OrgSummary, Page,
  Policy, PrintRules, Role, Rule, RuleMatch, RuleTest, SavedView, SearchResults, SetSetting, SettingsTarget,
  SettingsView, UpdateInvite, UpdateMember, UpdateNetworking, UpdateRole, UpdateRule, WaitingItem, Write
} from './types'

const orgsPath = '/v1/orgs'
function segment (value: string): string {
  if (value === '.' || value === '..') throw new TypeError('Invalid organisation API path segment.')
  return encodeURIComponent(value)
}

const orgPath = (org: string) => `${orgsPath}/${segment(org)}`
const memberPath = (org: string, account: string) => `${orgPath(org)}/members/${segment(account)}`
const invitePath = (org: string, id: string) => `${orgPath(org)}/invites/${segment(id)}`
const inviteCodePath = (code: string) => `/v1/org-invites/${segment(code)}`
const groupPath = (org: string, group: string) => `${orgPath(org)}/groups/${segment(group)}`

function queryString (query: object): string {
  const params: string[] = []
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) continue
    const encoded = Array.isArray(value) ? value.map(encodeURIComponent).join(',') : encodeURIComponent(String(value))
    params.push(`${encodeURIComponent(key)}=${encoded}`)
  }
  return params.length ? `?${params.join('&')}` : ''
}

export class OrgApiError extends CloudError {
  readonly title: string
  readonly request_id: string | undefined

  constructor (status: number, fallback: string, body: Record<string, unknown> = {}) {
    const title = typeof body.title === 'string' ? body.title : fallback
    const code = typeof body.code === 'string' ? body.code : undefined
    super(title, status, code, body)
    this.title = title
    this.request_id = typeof body.request_id === 'string' ? body.request_id : undefined
  }
}

const UNREACHABLE = 'The Muon3D service could not be reached.'
const UNREADABLE = 'The Muon3D service sent an unreadable answer.'

function answerOf (text: string): Record<string, unknown> {
  const data: unknown = text ? JSON.parse(text) : {}
  return data && typeof data === 'object' ? data as Record<string, unknown> : {}
}

// Pin the destination to the Control page, including the configured e2e origin.
// A saved console URL can point to another deployment for printer/account calls.
async function send (
  origin: string, method: string, path: string, body: unknown, token: string | null, signal?: AbortSignal
): Promise<Response> {
  const headers: Record<string, string> = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  try {
    const response = await fetch(origin + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
      signal: signal ?? AbortSignal.timeout(12_000)
    })
    noteCloudReached()
    return response
  } catch (error) {
    if (signal?.aborted) throw error
    noteCloudUnreachable()
    throw new OrgApiError(0, UNREACHABLE)
  }
}

async function request<T> (method: string, path: string, body?: unknown, signal?: AbortSignal, raw?: false): Promise<T>
async function request (method: string, path: string, body: unknown, signal: AbortSignal | undefined, raw: true): Promise<Response>
async function request<T> (
  method: string, path: string, body?: unknown, signal?: AbortSignal, raw = false
): Promise<T | Response> {
  if (!(orgConsoleEnabled() || fleetOwnerEnabled())) throw new OrgApiError(0, INSECURE_ORIGIN_MESSAGE)
  const origin = window.location.origin
  let token = storedToken()
  const account = confirmedAccountId(token)
  let revision = deletionRevision()
  let response = await send(origin, method, path, body, token, signal)
  // Only refresh while the stored session is confirmed for this same account
  // and the shared cloud session targets this Control deployment.
  if (response.status === 401 && token && account && cloudBaseUrl() === origin && confirmedAccountId(storedToken()) === account) {
    const current = storedToken()
    const outcome = current !== token ? 'ok' : await refreshOutcome()
    signal?.throwIfAborted()
    const next = storedToken()
    if (outcome === 'ok' && next && confirmedAccountId(next) === account) {
      token = next
      revision = deletionRevision()
      response = await send(origin, method, path, body, token, signal)
    } else if (outcome === 'unreachable') {
      throw new OrgApiError(0, UNREACHABLE)
    }
  }
  if (response.ok && raw) return response

  let data: Record<string, unknown>
  try {
    data = answerOf(await response.text())
  } catch (error) {
    if (signal?.aborted) throw error
    throw new OrgApiError(response.status, UNREADABLE)
  }
  if (token && token === storedToken()) {
    observeDeletion(method, path, response.status, data, revision)
    if (response.status === 401 && account && confirmedAccountId(token) === account) {
      sessionRefused(token, typeof data.reason === 'string' ? data.reason : undefined)
    }
  }
  if (!response.ok) {
    const fallback = typeof data.error === 'string' ? data.error : `The Muon3D service answered ${response.status}.`
    throw new OrgApiError(response.status, fallback, data)
  }
  return data as T
}

function download (path: string, signal?: AbortSignal): Promise<Response> {
  return request('GET', path, undefined, signal, true)
}

function createInvite (org: string, body: EmailInvite): Promise<Write<EmailInviteResult>>
function createInvite (org: string, body: LinkInvite): Promise<Write<Invite>>
function createInvite (org: string, body: EmailInvite | LinkInvite): Promise<Write<EmailInviteResult | Invite>>
function createInvite (org: string, body: EmailInvite | LinkInvite): Promise<Write<EmailInviteResult | Invite>> {
  return request('POST', `${orgPath(org)}/invites`, body)
}

type AuditExportQuery = Omit<AuditQuery, 'limit' | 'cursor'>

export const orgApi = {
  // 5.3 Organisations
  listOrgs: (signal?: AbortSignal) => request<Items<OrgBrief>>('GET', orgsPath, undefined, signal),
  createOrg: (body: CreateOrg) => request<Write<Org>>('POST', orgsPath, body),
  getOrg: (org: string, signal?: AbortSignal) => request<Org>('GET', orgPath(org), undefined, signal),
  updateOrg: (org: string, body: Partial<Pick<Org, 'name' | 'time_zone'>>) =>
    request<Write<Org>>('PATCH', orgPath(org), body),
  deleteOrg: (org: string, body: { confirm_name: string }) => request<Audited>('DELETE', orgPath(org), body),
  leaveOrg: (org: string) => request<Audited>('POST', `${orgPath(org)}/leave`, {}),
  addDomain: (org: string, body: { domain: string }) =>
    request<Write<Domain & { verified_at: null }>>('POST', `${orgPath(org)}/domains`, body),
  verifyDomain: (org: string, domain: string) =>
    request<Write<{ domain: string, verified_at: string }>>('POST', `${orgPath(org)}/domains/${segment(domain)}/verify`, {}),
  removeDomain: (org: string, domain: string) =>
    request<Audited>('DELETE', `${orgPath(org)}/domains/${segment(domain)}`),

  // 5.4 Members
  listMembers: (org: string, query: MemberQuery = {}, signal?: AbortSignal) =>
    request<Page<Member>>('GET', `${orgPath(org)}/members${queryString(query)}`, undefined, signal),
  getMember: (org: string, account: string, signal?: AbortSignal) =>
    request<Member>('GET', memberPath(org, account), undefined, signal),
  updateMember: (org: string, account: string, body: UpdateMember) =>
    request<Write<Member>>('PATCH', memberPath(org, account), body),
  addMemberGroup: (org: string, account: string, body: { group_id: string }) =>
    request<Write<Member>>('POST', `${memberPath(org, account)}/groups`, body),
  removeMemberGroup: (org: string, account: string, group: string) =>
    request<Write<Member>>('DELETE', `${memberPath(org, account)}/groups/${segment(group)}`),
  removeMember: (org: string, account: string) => request<Audited>('DELETE', memberPath(org, account)),
  bulkMembers: (org: string, body: BulkMembers) =>
    request<Write<BulkResult>>('POST', `${orgPath(org)}/members/bulk`, body),
  remindMember: (org: string, account: string) =>
    request<Audited>('POST', `${memberPath(org, account)}/reminder`, {}),
  exportMembersCsv: (org: string, query: MemberQuery = {}, signal?: AbortSignal) =>
    download(`${orgPath(org)}/members/export.csv${queryString(query)}`, signal),
  listWaiting: (org: string, signal?: AbortSignal) =>
    request<Items<WaitingItem>>('GET', `${orgPath(org)}/members/waiting`, undefined, signal),
  approveWaiting: (org: string, account: string, body: ApproveWaiting) =>
    request<Write<Member>>('POST', `${orgPath(org)}/members/waiting/${segment(account)}/approve`, body),
  declineWaiting: (org: string, account: string) =>
    request<Audited>('POST', `${orgPath(org)}/members/waiting/${segment(account)}/decline`, {}),
  approveWaitingRule: (org: string, body: { rule_id: string }) =>
    request<Write<{ approved: number }>>('POST', `${orgPath(org)}/members/waiting/approve-rule`, body),

  // 5.5 Invites
  listInvites: (org: string, signal?: AbortSignal) =>
    request<Items<Invite>>('GET', `${orgPath(org)}/invites`, undefined, signal),
  createInvite,
  updateInvite: (org: string, id: string, body: UpdateInvite) =>
    request<Write<Invite>>('PATCH', invitePath(org, id), body),
  resendInvite: (org: string, id: string) => request<Write<Invite>>('POST', `${invitePath(org, id)}/resend`, {}),
  revokeInvite: (org: string, id: string) =>
    request<Write<Invite & { state: 'revoked' }>>('POST', `${invitePath(org, id)}/revoke`, {}),
  getInvite: (code: string, signal?: AbortSignal) =>
    request<InvitePreview>('GET', inviteCodePath(code), undefined, signal),
  acceptInvite: (code: string) =>
    request<Write<{ org_id: string, status: 'active' | 'waiting_approval' }>>('POST', `${inviteCodePath(code)}/accept`, {}),
  declineInvite: (code: string) => request<Audited>('POST', `${inviteCodePath(code)}/decline`, {}),
  listMyInvites: (signal?: AbortSignal) =>
    request<Items<AccountInvite>>('GET', '/v1/me/org-invites', undefined, signal),

  // 5.6 Enrolment
  listRules: (org: string, signal?: AbortSignal) =>
    request<Items<Rule>>('GET', `${orgPath(org)}/enrolment-rules`, undefined, signal),
  createRule: (org: string, body: CreateRule) => request<Write<Rule>>('POST', `${orgPath(org)}/enrolment-rules`, body),
  updateRule: (org: string, id: string, body: UpdateRule) =>
    request<Write<Rule>>('PATCH', `${orgPath(org)}/enrolment-rules/${segment(id)}`, body),
  deleteRule: (org: string, id: string) =>
    request<Audited>('DELETE', `${orgPath(org)}/enrolment-rules/${segment(id)}`),
  orderRules: (org: string, body: { ids: string[] }) =>
    request<Write<Items<Rule>>>('PUT', `${orgPath(org)}/enrolment-rules/order`, body),
  testRule: (org: string, body: RuleTest) =>
    request<{ match: RuleMatch | null }>('POST', `${orgPath(org)}/enrolment-rules/test`, body),

  // 5.7 Roles and policy
  listRoles: (org: string, signal?: AbortSignal) =>
    request<Items<Role>>('GET', `${orgPath(org)}/roles`, undefined, signal),
  createRole: (org: string, body: CreateRole) => request<Write<Role>>('POST', `${orgPath(org)}/roles`, body),
  updateRole: (org: string, id: string, body: UpdateRole) =>
    request<Write<Role>>('PATCH', `${orgPath(org)}/roles/${segment(id)}`, body),
  deleteRole: (org: string, id: string) => request<Audited>('DELETE', `${orgPath(org)}/roles/${segment(id)}`),
  getPolicy: (org: string) => request<Policy>('GET', `${orgPath(org)}/policy`),
  updatePolicy: (org: string, body: Omit<Policy, 'grace_days'>) =>
    request<Write<Policy>>('PUT', `${orgPath(org)}/policy`, body),

  // 5.8 Groups and printers
  listGroups: (org: string, query: GroupQuery = {}, signal?: AbortSignal) =>
    request<Page<Group> & { next_cursor: null }>('GET', `${orgPath(org)}/groups${queryString(query)}`, undefined, signal),
  createGroup: (org: string, body: { name: string }) => request<Write<Group>>('POST', `${orgPath(org)}/groups`, body),
  updateGroup: (org: string, id: string, body: { name: string }) => request<Write<Group>>('PATCH', groupPath(org, id), body),
  deleteGroup: (org: string, id: string) => request<Audited>('DELETE', groupPath(org, id)),
  setGroupPrinters: (org: string, id: string, body: { printer_ids: string[] }) =>
    request<Write<Group>>('PUT', `${groupPath(org, id)}/printers`, body),
  addGroupPeople: (org: string, id: string, body: { account_ids: string[] }) =>
    request<Write<Group>>('POST', `${groupPath(org, id)}/people`, body),
  removeGroupPerson: (org: string, id: string, account: string) =>
    request<Write<Group>>('DELETE', `${groupPath(org, id)}/people/${segment(account)}`),
  listPrinters: (org: string, signal?: AbortSignal) =>
    request<Items<OrgPrinter>>('GET', `${orgPath(org)}/printers`, undefined, signal),
  addPrinter: (org: string, body: { printer_id: string, group_id?: string }) =>
    request<Write<OrgPrinter>>('POST', `${orgPath(org)}/printers`, body),
  removePrinter: (org: string, id: string) => request<Audited>('DELETE', `${orgPath(org)}/printers/${segment(id)}`),
  getPrintRules: (org: string, id: string, signal?: AbortSignal) =>
    request<PrintRules>('GET', `${orgPath(org)}/printers/${segment(id)}/print-rules`, undefined, signal),

  // 5.9–5.10 Settings and networking
  getSettings: (org: string, query: SettingsTarget, signal?: AbortSignal) =>
    request<SettingsView>('GET', `${orgPath(org)}/settings${queryString(query)}`, undefined, signal),
  setSetting: (org: string, body: SetSetting) => request<Write<SettingsView>>('PUT', `${orgPath(org)}/settings`, body),
  resetSettings: (org: string, query: SettingsTarget & { key?: Key }) =>
    request<Write<SettingsView>>('DELETE', `${orgPath(org)}/settings${queryString(query)}`),
  getNetworking: (org: string) => request<Networking>('GET', `${orgPath(org)}/networking`),
  updateNetworking: (org: string, body: UpdateNetworking) =>
    request<Write<Networking>>('PUT', `${orgPath(org)}/networking`, body),

  // 5.11 Summary, search and saved views
  getSummary: (org: string, signal?: AbortSignal) =>
    request<OrgSummary>('GET', `${orgPath(org)}/summary`, undefined, signal),
  search: (org: string, q: string, signal?: AbortSignal) =>
    request<SearchResults>('GET', `${orgPath(org)}/search${queryString({ q })}`, undefined, signal),
  listSavedViews: (org: string, kind: SavedView['kind'], signal?: AbortSignal) =>
    request<Items<SavedView>>('GET', `${orgPath(org)}/saved-views${queryString({ kind })}`, undefined, signal),
  createSavedView: (org: string, body: Omit<SavedView, 'id'>) =>
    request<Write<SavedView>>('POST', `${orgPath(org)}/saved-views`, body),
  updateSavedView: (org: string, id: string, body: Pick<SavedView, 'name'>) =>
    request<Write<SavedView>>('PUT', `${orgPath(org)}/saved-views/${segment(id)}`, body),
  deleteSavedView: async (org: string, id: string): Promise<void> => {
    // Section 5.11 specifies a 204 for this route.
    await request('DELETE', `${orgPath(org)}/saved-views/${segment(id)}`)
  },

  // 5.12 Audit
  listAudit: (org: string, query: AuditQuery = {}, signal?: AbortSignal) =>
    request<Page<AuditEntry>>('GET', `${orgPath(org)}/audit${queryString(query)}`, undefined, signal),
  exportAuditCsv: (org: string, query: AuditExportQuery = {}, signal?: AbortSignal) =>
    download(`${orgPath(org)}/audit/export.csv${queryString(query)}`, signal),
  exportAuditJson: (org: string, query: AuditExportQuery = {}, signal?: AbortSignal) =>
    download(`${orgPath(org)}/audit/export.json${queryString(query)}`, signal)
}
