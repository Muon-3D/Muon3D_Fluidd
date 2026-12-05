import type { Org, Perm, PermScope } from './types'

type GrantedScope = Exclude<PermScope, 'none'>

export type OrgPage =
  | 'overview' | 'people' | 'invites' | 'waiting'
  | 'roles' | 'editRoles' | 'policy' | 'enrolment'
  | 'groups' | 'editGroups' | 'settings' | 'orgSettings'
  | 'networking' | 'audit' | 'billing' | 'rename' | 'delete'

export function can (org: Org | null | undefined, perm: Perm, scope: GrantedScope = 'own_groups'): boolean {
  const granted = org?.my_permissions[perm]
  return granted === 'all' || (scope === 'own_groups' && granted === 'own_groups')
}

export function pageAllowed (org: Org | null | undefined, page: OrgPage): boolean {
  if (!org?.console_access) return false

  switch (page) {
    case 'overview':
      return true
    case 'people':
    case 'invites':
    case 'waiting':
    case 'roles':
      return can(org, 'manage_members')
    case 'editRoles':
    case 'policy':
    case 'enrolment':
      return can(org, 'manage_members', 'all')
    case 'groups':
    case 'settings':
      return can(org, 'settings')
    case 'editGroups':
    case 'orgSettings':
    case 'networking':
    case 'rename':
      return can(org, 'settings', 'all')
    case 'audit':
      return can(org, 'manage_members', 'all') || can(org, 'settings', 'all')
    case 'billing':
      return can(org, 'billing', 'all')
    case 'delete':
      return org.my_role.id === 'rol_owner'
  }
}
