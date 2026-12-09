import Vue from 'vue'
import { fleetOwnerEnabled, orgConsoleEnabled } from '@/services/flags'
import { currentAccount, onAccountCleared } from '@/services/muon-cloud/account-events'
import { orgApi } from './api'
import type { Org, OrgBrief } from './types'

/** `{ account, org }`: the saved org belongs to the account that chose it and is restored only for that account (KAN-9340). */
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
  // The saved org is left in storage: it names its account, so the same account gets it back on its next
  // sign-in and nobody else does (a stored session refused before it was announced, or a sign-out in a page that never
  // loaded this module, left it behind and the next account inherited it).
})

/** The saved org, only when it was chosen by the account signed in now. An old plain-string value names no account: ignored. */
function savedOrg (): string | null {
  const who = currentAccount().id
  if (!who) return null
  try {
    const raw = localStorage.getItem(ACTIVE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as { account?: unknown, org?: unknown } | null
    return saved && typeof saved === 'object' && saved.account === who && typeof saved.org === 'string' ? saved.org : null
  } catch {
    return null
  }
}

function saveOrg (org: string) {
  const who = currentAccount().id
  if (!who) return
  try {
    localStorage.setItem(ACTIVE_KEY, JSON.stringify({ account: who, org }))
  } catch {
    // The selection still works for this session.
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
  saveOrg(id)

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
