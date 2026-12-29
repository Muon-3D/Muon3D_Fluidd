/** Product discovery only. The console checks access when the product is opened. */
import Vue from 'vue'
import { menuSession } from '@/services/muon-cloud/menu-session'
import { staffProducts } from '@/services/suite/header'
import type { CloudAccount } from '@/services/muon-cloud/api'

// Both headers read through this module. Observe the early answer in place
// as soon as the UI loads, before either header can subscribe.
Vue.observable(menuSession)

export type StaffRole = 'admin' | 'moderator'

export function staffRole (account: Pick<CloudAccount, 'staff_role'> | null | undefined): StaffRole | null {
  const value = account?.staff_role
  if (value === 'admin') return 'admin'
  if (value === 'moderator') return 'moderator'
  return null
}

export function staffMenuItems (role: StaffRole | null): string[] {
  return staffProducts(undefined, role)
}

export function accountProducts (account: CloudAccount | null) {
  const current = menuSession.current
  if (current && current.id === account?.id) return staffProducts(current.roles, current.legacy)
  return staffMenuItems(staffRole(account))
}
