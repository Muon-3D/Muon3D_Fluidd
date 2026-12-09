export type Perm = 'print'|'upload'|'control'|'settings'|'share'|'manage_members'|'billing'
export type PermScope = 'all'|'own_groups'|'none'
export type OrgType = 'school'|'business'|'makerspace'|'lab'
export interface RoleRef { id: string, label: string }
export interface GroupRef { id: string, name: string }
export interface Org {
  id: string, name: string, type: OrgType, time_zone: string,
  created_at: string, created_by_name: string,
  my_role: RoleRef, my_permissions: Record<Perm, PermScope>, console_access: boolean,
  labels: { teacher: string, member: string, viewer: string },
  domains: Array<{ domain: string, verified_at: string|null, txt_name: string, txt_value: string }>,
  counts: { printers: number, people: number, waiting: number, invites: number, groups: number },
  capabilities: { printer_sink: boolean, google_workspace: boolean, microsoft_tenant: boolean, sso: false, self_hosted_link: false, billing: false }
}
export interface OrgBrief {
  id: string, name: string, type: OrgType, my_role: RoleRef, console_access: boolean,
  // KAN-9602: set by GET /v1/orgs once the console serves it; absent from older responses.
  status?: 'active' | 'suspended', joined_at?: string, member_count?: number
}
/** GET /v1/orgs: the caller's memberships and the saved default (last used), `null` when none is saved. */
export interface OrgList { items: OrgBrief[], default_org?: string | null }
// Organisation membership on GET /v1/me (section 5.3).
export interface MeOrgMembership {
  id: string;
  name: string;
  role: string;
  status: 'active' | 'waiting_approval' | 'suspended';
  policy_due: Member['policy_due'];
}

export interface Member {
  account_id: string, name: string, email: string, avatar_url: string|null,
  role: RoleRef, groups: GroupRef[], status: 'active'|'suspended',
  joined_via: 'created'|'invite'|'invite_link'|'email_domain'|'google_workspace'|'microsoft_tenant',
  joined_at: string, signin: 'passkey'|'totp'|'none',
  last_active_at: string|null, last_active_device: string|null,
  policy_due: { kind: '2fa'|'passkey', due_at: string } | null,
  require_passkey: boolean, suspended_reason: string|null,
  allows: string
}

export interface Invite {
  id: string, kind: 'email'|'link', email: string|null, name: string|null,
  url: string|null, // link only: "https://control.muon3d.com/org/join/<code>"; email invites never expose their code here
  role: RoleRef, group: GroupRef|null, needs_approval: boolean,
  max_uses: number|null, uses: number, expires_at: string,
  state: 'pending'|'accepted'|'expired'|'revoked', // 'expired' is computed: pending and past expires_at
  accepted_by_name: string|null, created_at: string, created_by_name: string
}

export interface Rule {
  id: string, position: number, kind: 'email_domain'|'google_workspace'|'microsoft_tenant', value: string,
  status: 'active'|'needs_verified_domain'|'needs_provider',
  default_role: RoleRef, default_group: GroupRef|null, needs_approval: boolean,
  joined_count: number, created_at: string
}

export type Key = 'update_window'|'update_policy'|'telemetry'|'print_rights'|'quiet_hours'|'material_allowlist'
export interface SettingsView {
  scope: 'org'|'group'|'printer', id: string,
  org: { id: string, name: string },
  group: GroupRef|null, // for scope=printer: the printer's group
  printer: { id: string, name: string }|null,
  rows: Array<{ key: Key, org: any|null, group: any|null, printer: any|null, // null = not set at that level ("inherits")
                effective: any, source: 'default'|'org'|'group'|'printer' }>, // rows in the Key order above
  diffs: {
    printer_vs_group: Array<{ key: Key, parent: any, child: any }>, // keys set at printer scope (parent = the group's effective value)
    group_vs_org: Array<{ key: Key, parent: any, child: any }> // keys set at group scope (parent = the org's effective value)
  },
  applies: { update_policy: 'next_check_in'|'not_yet', update_window: 'next_check_in'|'not_yet', telemetry: 'next_check_in'|'not_yet',
             print_rights: 'at_print', quiet_hours: 'at_print', material_allowlist: 'at_print' }
}

export interface AuditEntry {
  id: string, at: string,
  actor: { kind: 'person'|'rule'|'system', account_id: string|null, name: string }, // rule: name "Enrolment rule <position>"
  action: string, action_label: string,
  target: { kind: string, id: string, label: string },
  detail: string, // plain text built by the server, e.g. "Teacher → Lab technician"
  before: any|null, after: any|null,
  result: 'done'|'held'|'failed', device: string|null
}

export interface Items<T> {
  items: T[];
}

export interface Page<T> extends Items<T> {
  next_cursor: string | null;
  total_estimate: number | null;
}

export interface Audited {
  audit_id: string;
}

export type Write<T> = T & Audited
export type Domain = Org['domains'][number]
export type CreateOrg = Pick<Org, 'name' | 'type' | 'time_zone'> & { domain?: string }

interface CursorQuery {
  q?: string;
  limit?: number;
  cursor?: string;
}

type Direction = 'asc' | 'desc'

export interface MemberQuery extends CursorQuery {
  role?: string[];
  group?: string[];
  status?: Member['status'][];
  joined_via?: Member['joined_via'][];
  signin?: Member['signin'][];
  last_active?: ('today' | '7d' | '30d' | 'over_30d' | 'never')[];
  sort?: 'name' | 'role' | 'joined_at' | 'last_active_at';
  dir?: Direction;
}

export interface UpdateMember {
  role_id?: string;
  status?: Member['status'];
  suspended_reason?: string;
  require_passkey?: boolean;
}

export type BulkMembers = { account_ids: string[] } & (
  | { action: 'change_role', role_id: string }
  | { action: 'add_to_group', group_id: string }
  | { action: 'suspend' | 'restore' | 'remove' }
)

export interface BulkResult {
  done: string[];
  failed: { account_id: string, code: string, title: string }[];
}

export interface WaitingItem {
  account_id: string;
  name: string;
  email: string;
  joined_via: Member['joined_via'];
  rule: Pick<Rule, 'id' | 'position' | 'kind'> | null;
  invite: { id: string, name: string } | null;
  role: RoleRef;
  group: GroupRef | null;
  created_at: string;
}

export interface ApproveWaiting {
  role_id?: string;
  group_id?: string;
}

export interface EmailInvite {
  kind: 'email';
  emails: string[];
  role_id: string;
  group_id?: string;
}

export interface LinkInvite {
  kind: 'link';
  name: string;
  role_id: string;
  group_id?: string;
  max_uses: number | null;
  expires_in_days: 1 | 7 | 30 | 90;
  needs_approval: boolean;
}

export type UpdateInvite = Partial<Omit<LinkInvite, 'kind' | 'group_id'>> & { group_id?: string | null }

export interface EmailInviteResult {
  created: Invite[];
  skipped: { email: string, reason: 'already_member' | 'already_invited' | 'invalid' }[];
}

export interface InvitePreview {
  org: Pick<Org, 'id' | 'name' | 'type'>;
  role_label: string;
  group_name: string | null;
  needs_approval: boolean;
  kind: Invite['kind'];
  state: 'valid' | 'expired' | 'used_up' | 'revoked' | 'wrong_account' | 'already_member';
  invited_email_masked: string | null;
}

export interface AccountInvite {
  code: string;
  org: Pick<Org, 'id' | 'name'>;
  role_label: string;
  group_name: string | null;
  expires_at: string;
}

export interface CreateRule {
  kind: Rule['kind'];
  value: string;
  default_role_id: string;
  default_group_id?: string;
  needs_approval: boolean;
}

export type UpdateRule = Partial<Pick<CreateRule, 'default_role_id' | 'needs_approval'>> & {
  default_group_id?: string | null;
}

export type RuleTest =
  | { email: string, google_hd?: never, ms_tid?: never }
  | { email?: never, google_hd: string, ms_tid?: never }
  | { email?: never, google_hd?: never, ms_tid: string }

export interface RuleMatch {
  rule_id: string;
  position: number;
  kind: Rule['kind'];
  role: RoleRef;
  group: GroupRef | null;
  needs_approval: boolean;
  signin_requirement: '2fa' | 'passkey' | null;
}

export interface Role {
  id: string;
  name: string;
  builtin: boolean;
  based_on: string | null;
  description: string;
  permissions: Record<Perm, PermScope>;
  member_count: number;
}

export type CreateRole = Pick<Role, 'name' | 'description' | 'permissions'> & { based_on: string }
export type UpdateRole = Partial<Pick<Role, 'name' | 'description' | 'permissions'>>

export interface Policy {
  member_can_edit: ('name' | 'avatar')[];
  require_2fa: boolean;
  require_passkey: boolean;
  grace_days: 14;
}

export interface GroupQuery {
  q?: string;
  has_overrides?: true;
  sort?: 'name' | 'printer_count' | 'people' | 'overrides';
  dir?: Direction;
}

export interface Group extends GroupRef {
  printer_ids: string[];
  printer_count: number;
  people: { total: number, by_role: { role: RoleRef, count: number }[] };
  overrides: number;
  created_at: string;
  created_by_name: string;
}

export interface OrgPrinter {
  id: string;
  name: string;
  model: string;
  version: string;
  online: boolean;
  last_seen: string | null;
  group: GroupRef | null;
  owner: { account_id: string, name: string };
}

type Day = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'
interface TimeWindow {
  start: string;
  end: string;
  days: Day[];
}

// Additions to GET /v1/printers rows and POST /v1/printers/:id/access (section 5.8).
export interface PrinterOrgFields {
  org: { id: string, name: string, group_id: string | null, group_name: string | null } | null;
  via: 'linked' | 'share' | 'org';
}

export interface PrinterAccessNetwork {
  network_allowed?: false;
}

export interface PrintRules {
  printer_id: string;
  time_zone: string;
  exempt: boolean;
  role_allowed: boolean;
  quiet_hours: TimeWindow | null;
  material_allowlist: string[] | null;
}

export type SettingsTarget = { scope: 'org', id?: never } | { scope: 'group' | 'printer', id: string }

export interface SettingValues {
  update_window: TimeWindow;
  update_policy: 'auto_idle' | 'ask';
  telemetry: 'minimal' | 'off';
  print_rights: 'all_members' | { roles: string[] };
  quiet_hours: TimeWindow | null;
  material_allowlist: ('PLA' | 'PETG' | 'ABS' | 'ASA' | 'TPU' | 'PA' | 'PC' | 'PVA' | 'HIPS')[] | null;
}

export type SetSetting = SettingsTarget & {
  [K in Key]: { key: K, value: SettingValues[K] }
}[Key]

export interface Network {
  id: string;
  name: string;
  cidr: string;
  applies_to: 'all' | string[];
}

export interface Proxy {
  host: string;
  port: number;
  bypass: string[];
}

export interface Networking {
  allowed_networks: Network[];
  proxy: Proxy | null;
  lan_only: boolean;
  self_hosted_link: { available: false };
}

export type UpdateNetworking = Pick<Networking, 'proxy' | 'lan_only'> & {
  allowed_networks: (Omit<Network, 'id'> & { id?: string })[];
}

export interface OrgSummary {
  printers: { total: number, online: number, groups: (GroupRef & { printer_ids: string[] })[], ungrouped: string[] };
  people: Group['people'];
  waiting: { total: number, first: WaitingItem[] };
  usage: {
    days: { day: string, prints: number, print_seconds: number }[];
    most_active: { group: GroupRef, prints: number } | null;
  } | null;
}

export interface SearchResults {
  people: Pick<Member, 'account_id' | 'name' | 'email'>[];
  printers: { id: string, name: string, group_name: string | null }[];
  groups: GroupRef[];
}

export interface SavedView {
  id: string;
  name: string;
  kind: 'members' | 'audit';
  query: string;
}

export interface AuditQuery extends CursorQuery {
  from?: string;
  to?: string;
  actor?: string[];
  action?: string[];
  target_kind?: ('person' | 'group' | 'printer' | 'setting' | 'invite' | 'rule' | 'role' | 'policy' | 'network' | 'org')[];
  result?: AuditEntry['result'][];
  device?: string;
}
