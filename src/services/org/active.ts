import Vue from 'vue'
import { fleetOwnerEnabled, orgConsoleEnabled } from '@/services/flags'
import { currentAccount, onAccountCleared } from '@/services/muon-cloud/account-events'
import { orgApi } from './api'
import type { Org, OrgBrief } from './types'

/** `{ account, org }`: the saved org belongs to the account that chose it and is restored only for that account (KAN-9340). */
const ACTIVE_KEY = 'muon3d.org.active'
/** `{ account, org }` in sessionStorage: this tab's own choice (KAN-9602). It beats the server default and never writes it. */
const TAB_KEY = 'muon3d.org.tab'

export const orgState = Vue.observable({
  orgs: [] as OrgBrief[],
  active: null as string | null,
  /** The org this tab alone uses, or null when the tab follows the default. */
  tab: null as string | null,
  /** The default saved on the account (last used), as the console reported it. */
  defaultOrg: null as string | null,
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
  orgState.tab = null
  orgState.defaultOrg = null
  orgState.org = null
  orgState.loading = false
  orgState.error = null
  forgetTab()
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

/** This tab's override, only when the account signed in now chose it. */
function savedTab (): string | null {
  const who = currentAccount().id
  if (!who) return null
  try {
    const raw = sessionStorage.getItem(TAB_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as { account?: unknown, org?: unknown } | null
    return saved && typeof saved === 'object' && saved.account === who && typeof saved.org === 'string' ? saved.org : null
  } catch {
    return null
  }
}

function saveTab (org: string) {
  const who = currentAccount().id
  if (!who) return
  try {
    sessionStorage.setItem(TAB_KEY, JSON.stringify({ account: who, org }))
  } catch {
    // The override still works until the page reloads.
  }
}

function forgetTab () {
  try {
    sessionStorage.removeItem(TAB_KEY)
  } catch {
    // Nothing to forget.
  }
}

/** `?org=<id>` on a Control URL opens that tab on that org. Read once, at the first load. */
function adoptUrlOrg () {
  try {
    const org = new URLSearchParams(window.location.search).get('org')
    if (org) saveTab(org)
  } catch {
    // No usable location (for example a worker): nothing to adopt.
  }
}

/**
 * The console has not shipped this route yet: keep the saved choice on this device only. A 404 is NOT taken as
 * that: the console answers 404 (body `{ error }`, no code) for an org the account is not in, and that must roll
 * back. A console without the route has no org list either, so the switcher is never drawn and never gets here.
 */
function endpointMissing (error: unknown): boolean {
  const { status } = error as { status?: number }
  return status === 405 || status === 501
}

const usable = (org: OrgBrief) => org.status !== 'suspended'

/** `remember: false` leaves this device's saved choice alone (a tab-only choice). */
export function setActiveOrg (id: string, remember = true): Promise<void> {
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
  if (remember) saveOrg(id)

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
  listResult = orgApi.listOrgs(request.signal).then(({ items, default_org: fromServer }) => {
    if (listing !== request) return
    orgState.orgs = items ?? []
    orgState.defaultOrg = typeof fromServer === 'string' ? fromServer : null
    loaded = true
    // Tab override, then the account's saved default, then this device's last choice, then the first org.
    // An id the account no longer belongs to is skipped without a word (no oracle on other orgs).
    adoptUrlOrg()
    const tab = savedTab()
    const pick = (id: string | null) => id === null ? undefined : items.find(org => org.id === id && usable(org))
    const byTab = pick(tab)
    const selected = byTab ?? pick(orgState.defaultOrg) ?? pick(savedOrg()) ?? items.find(usable)
    orgState.tab = byTab ? byTab.id : null
    if (!byTab && tab) forgetTab()
    if (selected) return setActiveOrg(selected.id, selected !== byTab)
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

/**
 * Switch the organisation from the account menu. Optimistic: the new org shows at once, and a refused save puts the
 * old one back and throws so the menu can say so. `tabOnly` keeps the choice to this tab (sessionStorage) and leaves
 * the account's default alone. A console that does not serve the default route yet keeps the choice on this device.
 */
export async function switchOrg (id: string, options: { tabOnly?: boolean } = {}): Promise<void> {
  const target = orgState.orgs.find(org => org.id === id)
  if (!target || !usable(target)) return
  const before = { active: orgState.active, tab: orgState.tab }

  if (options.tabOnly) {
    saveTab(id)
    orgState.tab = id
    return setActiveOrg(id, false)
  }

  // A deliberate switch for everyone replaces this tab's own choice.
  forgetTab()
  orgState.tab = null
  const opened = setActiveOrg(id)
  try {
    await orgApi.setDefaultOrg(id)
    orgState.defaultOrg = id
  } catch (error) {
    if (!endpointMissing(error)) {
      if (before.tab) {
        saveTab(before.tab)
        orgState.tab = before.tab
      }
      if (before.active) await setActiveOrg(before.active, !before.tab)
      if ((error as { status?: number }).status === 404) {
        // The list is stale (left or removed from that org): fetch it again so the menu stops offering it.
        loaded = false
        loadActiveOrg().catch(() => undefined)
      }
      throw error
    }
  }
  return opened
}

/** Back to following the account's default in this tab. */
export function resetTabOrg (): Promise<void> {
  forgetTab()
  orgState.tab = null
  const next = [orgState.defaultOrg, savedOrg()].map(id => orgState.orgs.find(org => org.id === id && usable(org))).find(Boolean) ??
    orgState.orgs.find(usable)
  return next ? setActiveOrg(next.id) : Promise.resolve()
}
