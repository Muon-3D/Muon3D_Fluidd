import type { Org, Perm, SettingValues } from './types'

interface GroupScope {
  groupId: string | null;
  memberGroupIds: readonly string[];
}

export type OrgPage =
  | 'overview' | 'people' | 'invites' | 'waiting'
  | 'roles' | 'editRoles' | 'policy' | 'enrolment'
  | 'groups' | 'editGroups' | 'settings' | 'orgSettings'
  | 'networking' | 'audit' | 'billing' | 'rename' | 'delete'

export function can (org: Org | null | undefined, perm: Perm, scope?: GroupScope): boolean {
  const granted = org?.my_permissions[perm]
  return granted === 'all' ||
    (granted === 'own_groups' && !!scope && scope.groupId !== null && scope.memberGroupIds.includes(scope.groupId))
}

/** Evaluate the print_rights setting. Quiet hours and materials have their own checks. */
export function passesPrintRights (roleId: string, rights: SettingValues['print_rights']): boolean {
  return roleId === 'rol_owner' || roleId === 'rol_admin' || rights === 'all_members' || rights.roles.includes(roleId)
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
      return org.my_permissions.manage_members !== 'none'
    case 'editRoles':
    case 'policy':
    case 'enrolment':
      return can(org, 'manage_members')
    case 'groups':
    case 'settings':
      return org.my_permissions.settings !== 'none'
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
      return org.my_role.id === 'rol_owner'
  }
}
