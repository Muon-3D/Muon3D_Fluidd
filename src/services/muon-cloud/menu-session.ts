import Vue from 'vue'
import { onAccountCleared } from './account-events'
import type { CloudAccount } from './cloud-account'

// The first session read precedes the app. Retain only the current account's
// menu inputs, without importing product code or persisting profile data.
interface MenuSession { id: string, roles: string[] | undefined, legacy: string | null }
export const menuSession = Vue.observable<{ current: MenuSession | null }>({ current: null })

onAccountCleared(next => {
  if (menuSession.current?.id !== next.id) menuSession.current = null
})

export function observeMembership (account: (CloudAccount & { staff_suspended?: boolean }) | undefined, roles: unknown, legacy: unknown) {
  if (typeof account?.id !== 'string' || !account.id) return
  if (account.staff_suspended || account.deletion) {
    menuSession.current = { id: account.id, roles: [], legacy: null }
    return
  }
  const role = legacy === undefined ? account.staff_role : legacy
  menuSession.current = Object.freeze({
    id: account.id,
    roles: roles == null ? undefined : Array.isArray(roles) ? roles.filter(r => typeof r === 'string') : [],
    legacy: typeof role === 'string' ? role : null
  })
}
