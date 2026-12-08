import Vue from 'vue'
import { fleetOwnerEnabled, orgConsoleEnabled } from '@/services/flags'
import { currentAccount, onAccountCleared } from '@/services/muon-cloud/account-events'
import { orgApi } from './api'
import type { Org, OrgBrief } from './types'

const ACTIVE_KEY = 'muon3d.org.active'

export const orgState = Vue.observable({
  orgs: [] as OrgBrief[],
  active: null as string | null,
  org: null as Org | null,
  loading: false,
  error: null as unknown
})

let listing: AbortController | null = null
let loaded = false
let details: AbortController | null = null
let listResult: Promise<void> | null = null
let detailResult: Promise<void> | null = null
let account = currentAccount().id

onAccountCleared(next => {
  if (next.id === account) return
  const previous = account
  account = next.id
  listing?.abort()
  details?.abort()
  listing = details = null
  listResult = detailResult = null
  loaded = false
  orgState.orgs = []
  orgState.active = null
  orgState.org = null
  orgState.loading = false
  orgState.error = null
  // After a reload `account` is still the signed-out value the module captured at import, so the first
  // sign-in is not an account change: keep the saved org. Only a known account that left forgets it.
  if (previous === null) return
  try {
    localStorage.removeItem(ACTIVE_KEY)
  } catch {
    // Nothing saved to clear.
  }
})

function savedOrg (): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

export function setActiveOrg (id: string): Promise<void> {
  if (!orgState.orgs.some(org => org.id === id)) return Promise.resolve()
  if (orgState.active === id) {
    if (detailResult) return detailResult
    if (orgState.org) return Promise.resolve()
  }

  details?.abort()
  const request = details = new AbortController()
  orgState.active = id
  orgState.org = null
  orgState.error = null
  orgState.loading = true
  try {
    localStorage.setItem(ACTIVE_KEY, id)
  } catch {
    // The selection still works for this session.
  }

  detailResult = orgApi.getOrg(id, request.signal).then(org => {
    if (details === request) orgState.org = org
  }).catch(error => {
    if (details === request) orgState.error = error
  }).finally(() => {
    if (details !== request) return
    details = null
    detailResult = null
    orgState.loading = false
  })
  return detailResult
}

/** Fetch memberships once per signed-in session. A failed fetch can be retried. */
export function loadActiveOrg (): Promise<void> {
  if (!account || !(orgConsoleEnabled() || fleetOwnerEnabled())) return Promise.resolve()
  if (listResult) return listResult
  if (loaded) return orgState.active ? setActiveOrg(orgState.active) : Promise.resolve()

  const request = listing = new AbortController()
  orgState.loading = true
  orgState.error = null
  listResult = orgApi.listOrgs(request.signal).then(({ items }) => {
    if (listing !== request) return
    orgState.orgs = items
    loaded = true
    const saved = savedOrg()
    const selected = items.find(org => org.id === saved) ?? items[0]
    if (selected) return setActiveOrg(selected.id)
  }).catch(error => {
    if (listing === request) orgState.error = error
  }).finally(() => {
    if (listing !== request) return
    listing = null
    listResult = null
    if (!details) orgState.loading = false
  })
  return listResult
}
