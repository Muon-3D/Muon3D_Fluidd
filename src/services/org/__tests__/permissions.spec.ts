import { describe, expect, it } from 'vitest'
import { can, pageAllowed, passesPrintRights, type OrgPage } from '../permissions'
import type { Org, Perm, PermScope } from '../types'

const perms: Perm[] = ['print', 'upload', 'control', 'settings', 'share', 'manage_members', 'billing']
const pages: OrgPage[] = [
  'overview', 'people', 'invites', 'waiting', 'roles', 'editRoles', 'policy',
  'enrolment', 'groups', 'editGroups', 'settings', 'orgSettings',
  'networking', 'audit', 'billing', 'rename', 'delete'
]

function role (id: string, scopes: PermScope[], access: boolean): Org {
  return {
    my_role: { id, label: id },
    my_permissions: Object.fromEntries(perms.map((perm, index) => [perm, scopes[index]])),
    console_access: access
  } as Org
}

const all: PermScope = 'all'
const own: PermScope = 'own_groups'
const none: PermScope = 'none'

describe('organisation permissions', () => {
  it('page table per built-in role', () => {
    const adminPages = pages.filter(page => page !== 'billing' && page !== 'delete')
    const teacherPages = ['overview', 'people', 'invites', 'waiting', 'roles', 'groups', 'settings']
    const builtins: Array<[Org, string[]]> = [
      [role('rol_owner', [all, all, all, all, all, all, all], true), pages],
      [role('rol_admin', [all, all, all, all, all, all, none], true), adminPages],
      [role('rol_teacher', [all, all, own, own, all, own, none], true), teacherPages],
      [role('rol_member', [all, all, none, none, none, none, none], false), []],
      [role('rol_viewer', [none, none, none, none, none, none, none], false), []]
    ]
    for (const [org, expected] of builtins) {
      for (const page of pages) {
        expect(pageAllowed(org, page), `${org.my_role.id}: ${page}`).toBe(expected.includes(page))
      }
    }
  })

  it('own_groups custom role', () => {
    const org = role('rol_custom', [none, none, none, none, none, own, none], true)
    const expected = ['overview', 'people', 'invites', 'waiting', 'roles']
    for (const page of pages) {
      expect(pageAllowed(org, page), page).toBe(expected.includes(page))
    }
    expect(can(org, 'manage_members')).toBe(false)
    expect(can(org, 'settings')).toBe(false)
  })

  it('limits own_groups printer settings to shared groups', () => {
    const org = role('rol_teacher', [all, all, own, own, all, own, none], true)
    const memberGroupIds = ['workshop']
    expect(can(org, 'settings', { groupId: 'workshop', memberGroupIds })).toBe(true)
    expect(can(org, 'settings', { groupId: 'studio', memberGroupIds })).toBe(false)
    expect(can(org, 'settings', { groupId: null, memberGroupIds })).toBe(false)
    expect(can(org, 'settings')).toBe(false)
  })

  it('Owners and Admins pass print_rights under the School preset', () => {
    const schoolPrintRights = { roles: ['rol_teacher', 'rol_member'] }
    expect(passesPrintRights('rol_owner', schoolPrintRights)).toBe(true)
    expect(passesPrintRights('rol_admin', schoolPrintRights)).toBe(true)
    expect(passesPrintRights('rol_teacher', schoolPrintRights)).toBe(true)
    expect(passesPrintRights('rol_member', schoolPrintRights)).toBe(true)
    expect(passesPrintRights('rol_viewer', schoolPrintRights)).toBe(false)
  })

  it('console_access', () => {
    expect(pageAllowed(role('rol_billing', [none, none, none, none, none, none, all], true), 'overview')).toBe(true)
    const paused = role('rol_admin', [all, all, all, all, all, all, none], false)
    expect(pages.some(page => pageAllowed(paused, page))).toBe(false)
    expect(pageAllowed(null, 'overview')).toBe(false)
  })

  it('fails closed with no org, no permissions or a missing permission key', () => {
    expect(can(null, 'print')).toBe(false)
    expect(can(undefined, 'print')).toBe(false)
    const noPermissions = { my_role: { id: 'rol_owner', label: 'Owner' }, console_access: true } as unknown as Org
    expect(can(noPermissions, 'print')).toBe(false)
    expect(can(noPermissions, 'manage_members')).toBe(false)
    expect(pageAllowed(noPermissions, 'people')).toBe(false)
    expect(pageAllowed(noPermissions, 'groups')).toBe(false)
    expect(pageAllowed(noPermissions, 'editRoles')).toBe(false)
    expect(pageAllowed(noPermissions, 'billing')).toBe(false)
    const partial = {
      my_role: { id: 'rol_custom', label: 'Custom' },
      my_permissions: { print: 'all' },
      console_access: true
    } as unknown as Org
    expect(can(partial, 'print')).toBe(true)
    expect(can(partial, 'billing')).toBe(false)
    expect(pageAllowed(partial, 'people')).toBe(false)
    expect(pageAllowed(partial, 'groups')).toBe(false)
    expect(pageAllowed(partial, 'billing')).toBe(false)
  })

  it('fails closed for an unknown permission or scope value', () => {
    const org = role('rol_admin', [all, all, all, all, all, all, none], true)
    const bogus = {
      ...org,
      my_permissions: { ...org.my_permissions, billing: 'everywhere', bogus: 'all' }
    } as unknown as Org
    expect(can(bogus, 'bogus' as Perm)).toBe(false)
    expect(can(bogus, 'billing')).toBe(false)
    expect(pageAllowed(bogus, 'billing')).toBe(false)
    const unknownScope = {
      ...org,
      my_permissions: { ...org.my_permissions, manage_members: 'everything', settings: 'everywhere' }
    } as unknown as Org
    expect(can(unknownScope, 'manage_members')).toBe(false)
    expect(pageAllowed(unknownScope, 'people')).toBe(false)
    expect(pageAllowed(unknownScope, 'groups')).toBe(false)
    expect(pageAllowed(unknownScope, 'settings')).toBe(false)
    expect(pageAllowed(org, 'bogus' as OrgPage)).toBe(false)
    const truthyAccess = { ...org, console_access: 'yes' } as unknown as Org
    expect(pageAllowed(truthyAccess, 'overview')).toBe(false)
  })

  it('fails closed for malformed group scope and a missing role', () => {
    const teacher = role('rol_teacher', [all, all, own, own, all, own, none], true)
    expect(can(teacher, 'settings', { groupId: 'workshop' } as never)).toBe(false)
    expect(can(teacher, 'settings', { groupId: undefined, memberGroupIds: ['workshop'] } as never)).toBe(false)
    expect(can(teacher, 'settings', { groupId: '', memberGroupIds: [''] })).toBe(false)
    expect(can(teacher, 'settings', null as never)).toBe(false)
    const noRole = { ...teacher, my_role: undefined } as unknown as Org
    expect(pageAllowed(noRole, 'delete')).toBe(false)
  })

  it('fails closed for print_rights with no role or a malformed value', () => {
    expect(passesPrintRights('', 'all_members')).toBe(false)
    expect(passesPrintRights(null as never, 'all_members')).toBe(false)
    expect(passesPrintRights('rol_teacher', null as never)).toBe(false)
    expect(passesPrintRights('rol_teacher', undefined as never)).toBe(false)
    expect(passesPrintRights('rol_teacher', 'everyone' as never)).toBe(false)
    expect(passesPrintRights('rol_teacher', { roles: 'rol_teacher' } as never)).toBe(false)
    expect(passesPrintRights('rol_custom', 'all_members')).toBe(true)
    expect(passesPrintRights('rol_owner', null as never)).toBe(true)
    expect(passesPrintRights('rol_admin', null as never)).toBe(true)
  })
})
