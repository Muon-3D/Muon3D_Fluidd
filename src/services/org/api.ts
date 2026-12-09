import { fleetOwnerEnabled, orgConsoleEnabled } from '@/services/flags'
import { confirmedAccountId } from '@/services/muon-cloud/account-events'
import {
  CloudError, INSECURE_ORIGIN_MESSAGE, cloudBaseUrl, orgConsoleRequest, sessionRefused, storedToken
} from '@/services/muon-cloud/api'
import type {
  AccountInvite, ApproveWaiting, AuditEntry, Audited, AuditQuery, BulkMembers, BulkResult, CreateOrg,
  CreateRole, CreateRule, Domain, EmailInvite, EmailInviteResult, Group, GroupQuery, Invite, InvitePreview,
  Items, Key, LinkInvite, Member, MemberQuery, Networking, Org, OrgList, OrgPrinter, OrgSummary, Page,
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

  constructor (error: CloudError) {
    const { body } = error
    const title = typeof body.title === 'string' ? body.title : error.message
    const code = typeof body.code === 'string' ? body.code : error.code
    super(title, error.status, code, body)
    this.title = title
    this.request_id = typeof body.request_id === 'string' ? body.request_id : undefined
  }
}

async function request<T> (method: string, path: string, body?: unknown, signal?: AbortSignal, raw = false): Promise<T> {
  if (!(orgConsoleEnabled() || fleetOwnerEnabled())) {
    throw new OrgApiError(new CloudError(INSECURE_ORIGIN_MESSAGE, 0, 'insecure_origin'))
  }
  const token = storedToken()
  const account = confirmedAccountId(token)
  if (!token || account === null) {
    const message = token ? 'Your account is still being confirmed.' : 'Sign in to use your organisation.'
    throw new OrgApiError(new CloudError(message, 401))
  }

  // Pin requests to the serving Control origin even if storage names a different console.
  const origin = window.location.origin
  const stillMine = () => confirmedAccountId(storedToken()) === account
  const mayRefresh = () => stillMine() && cloudBaseUrl() === origin
  try {
    return await orgConsoleRequest<T>(method, path, body, token, mayRefresh, { signal, raw })
  } catch (error) {
    if (!(error instanceof CloudError)) throw error
    if (error.status === 401 && token === storedToken() && stillMine()) {
      sessionRefused(token, typeof error.body.reason === 'string' ? error.body.reason : undefined)
    }
    throw new OrgApiError(error)
  }
}

function download (path: string, signal?: AbortSignal): Promise<Response> {
  return request<Response>('GET', path, undefined, signal, true)
}

function createInvite (org: string, body: EmailInvite): Promise<Write<EmailInviteResult>>
function createInvite (org: string, body: LinkInvite): Promise<Write<Invite>>
function createInvite (org: string, body: EmailInvite | LinkInvite): Promise<Write<EmailInviteResult | Invite>>
function createInvite (org: string, body: EmailInvite | LinkInvite): Promise<Write<EmailInviteResult | Invite>> {
  return request('POST', `${orgPath(org)}/invites`, body)
}

type AuditExportQuery = Omit<AuditQuery, 'limit' | 'cursor'>

export const orgApi = {
  // Not served yet: muon-link-cloud ORG_ROUTES is empty on main (8 Dec); routes land with E08-T02 onward.
  // 5.3 Organisations // not served yet
  listOrgs: (signal?: AbortSignal) => request<OrgList>('GET', orgsPath, undefined, signal),
  // The saved default org (last used), kept on the account so every device opens the same one (KAN-9602).
  setDefaultOrg: (org: string) => request<{ ok: boolean, org_id: string }>('PUT', '/v1/me/active-org', { org_id: org }),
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

  // 5.4 Members // not served yet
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

  // 5.5 Invites // not served yet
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

  // 5.6 Enrolment // not served yet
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

  // 5.7 Roles and policy // not served yet
  listRoles: (org: string, signal?: AbortSignal) =>
    request<Items<Role>>('GET', `${orgPath(org)}/roles`, undefined, signal),
  createRole: (org: string, body: CreateRole) => request<Write<Role>>('POST', `${orgPath(org)}/roles`, body),
  updateRole: (org: string, id: string, body: UpdateRole) =>
    request<Write<Role>>('PATCH', `${orgPath(org)}/roles/${segment(id)}`, body),
  deleteRole: (org: string, id: string) => request<Audited>('DELETE', `${orgPath(org)}/roles/${segment(id)}`),
  getPolicy: (org: string) => request<Policy>('GET', `${orgPath(org)}/policy`),
  updatePolicy: (org: string, body: Omit<Policy, 'grace_days'>) =>
    request<Write<Policy>>('PUT', `${orgPath(org)}/policy`, body),

  // 5.8 Groups and printers // not served yet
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

  // 5.9 Settings // not served yet
  getSettings: (org: string, query: SettingsTarget, signal?: AbortSignal) =>
    request<SettingsView>('GET', `${orgPath(org)}/settings${queryString(query)}`, undefined, signal),
  setSetting: (org: string, body: SetSetting) => request<Write<SettingsView>>('PUT', `${orgPath(org)}/settings`, body),
  resetSettings: (org: string, query: SettingsTarget & { key?: Key }) =>
    request<Write<SettingsView>>('DELETE', `${orgPath(org)}/settings${queryString(query)}`),

  // 5.10 Networking // not served yet
  getNetworking: (org: string) => request<Networking>('GET', `${orgPath(org)}/networking`),
  updateNetworking: (org: string, body: UpdateNetworking) =>
    request<Write<Networking>>('PUT', `${orgPath(org)}/networking`, body),

  // 5.11 Summary, search and saved views // not served yet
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

  // 5.12 Audit // not served yet
  listAudit: (org: string, query: AuditQuery = {}, signal?: AbortSignal) =>
    request<Page<AuditEntry>>('GET', `${orgPath(org)}/audit${queryString(query)}`, undefined, signal),
  exportAuditCsv: (org: string, query: AuditExportQuery = {}, signal?: AbortSignal) =>
    download(`${orgPath(org)}/audit/export.csv${queryString(query)}`, signal),
  exportAuditJson: (org: string, query: AuditExportQuery = {}, signal?: AbortSignal) =>
    download(`${orgPath(org)}/audit/export.json${queryString(query)}`, signal)
}
