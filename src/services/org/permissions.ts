import type { Org, Perm, SettingValues } from './types'

// Display hints only: the server enforces these checks, including for waiting, suspended and past-due members.

interface GroupScope {
  groupId: string | null;
  memberGroupIds: readonly string[];
}

export type OrgPage =
  | 'overview' | 'people' | 'invites' | 'waiting'
  | 'roles' | 'editRoles' | 'policy' | 'enrolment'
  | 'groups' | 'editGroups' | 'settings' | 'orgSettings'
  | 'networking' | 'audit' | 'billing' | 'rename' | 'delete'

const PERMS: readonly Perm[] = ['print', 'upload', 'control', 'settings', 'share', 'manage_members', 'billing']

// Fail closed: no org, an unknown permission or a missing/unknown scope value grants nothing.
function grantedScope (org: Org | null | undefined, perm: Perm): unknown {
  if (!org || !PERMS.includes(perm)) return undefined
  const permissions = org.my_permissions as Partial<Record<Perm, unknown>> | null | undefined
  return permissions?.[perm]
}

function anyScope (org: Org | null | undefined, perm: Perm): boolean {
  const granted = grantedScope(org, perm)
  return granted === 'all' || granted === 'own_groups'
}

export function can (org: Org | null | undefined, perm: Perm, scope?: GroupScope): boolean {
  const granted = grantedScope(org, perm)
  if (granted === 'all') return true
  if (granted !== 'own_groups' || !scope) return false
  const groupId: unknown = scope.groupId
  const memberGroupIds: unknown = scope.memberGroupIds
  return typeof groupId === 'string' && groupId !== '' && Array.isArray(memberGroupIds) && memberGroupIds.includes(groupId)
}

/** Evaluate the print_rights setting. Quiet hours and materials have their own checks. */
export function passesPrintRights (roleId: string, rights: SettingValues['print_rights']): boolean {
  const role: unknown = roleId
  if (typeof role !== 'string' || role === '') return false
  if (role === 'rol_owner' || role === 'rol_admin') return true
  if (rights === 'all_members') return true
  const roles = (rights as { roles?: unknown } | null | undefined)?.roles
  return Array.isArray(roles) && roles.includes(role)
}

export function pageAllowed (org: Org | null | undefined, page: OrgPage): boolean {
  if (org?.console_access !== true) return false

  switch (page) {
    case 'overview':
      return true
    case 'people':
    case 'invites':
    case 'waiting':
    case 'roles':
      return anyScope(org, 'manage_members')
    case 'editRoles':
    case 'policy':
    case 'enrolment':
      return can(org, 'manage_members')
    case 'groups':
    case 'settings':
      return anyScope(org, 'settings')
    case 'editGroups':
    case 'orgSettings':
    case 'networking':
    case 'rename':
      return can(org, 'settings')
    case 'audit':
      return can(org, 'manage_members') || can(org, 'settings')
    case 'billing':
      return can(org, 'billing')
    case 'delete':
      return (org.my_role as { id?: unknown } | null | undefined)?.id === 'rol_owner'
    default:
      return false
  }
}
