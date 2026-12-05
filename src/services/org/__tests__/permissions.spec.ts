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
})
