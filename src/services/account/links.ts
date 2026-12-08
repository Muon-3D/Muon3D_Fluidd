/**
 * Where Control's account links point (E04-T24, V3-SPEC §1.5 / §6).
 *
 * When the accounts-host cut-over flag (`VITE_CONTROL_ACCOUNTS_SIGNIN`) is on
 * for this origin, account links go to `accounts.muon3d.com/account` (or the
 * configured e2e accounts host) — except the sections the accounts host has
 * no page for (`tokens`, `library`, `plan`), which stay in Control. Otherwise
 * they keep pointing to Control's own `/account` routes so existing Control
 * flows and tests stay unchanged.
 */
import { ACCOUNTS_ORIGIN, accountsOrigin, accountsSignInEnabled } from '@/services/muon-cloud/accounts'

export const ACCOUNTS_ACCOUNT_URL = `${ACCOUNTS_ORIGIN}/account`

const SECTION_PATH: Record<string, string> = {
  '': '',
  overview: '',
  profile: '/profile',
  security: '/security',
  sessions: '/sessions',
  devices: '/sessions',
  apps: '/apps',
  tokens: '/tokens',
  printers: '/printers',
  privacy: '/privacy',
  data: '/privacy',
  delete: '/privacy#delete',
  notifications: '/notifications',
  library: '/library',
  plan: '/plan'
}

/** Sections with no page on the accounts host: they stay in Control even when cut over. */
const CONTROL_ONLY_SECTIONS = new Set(['tokens', 'library', 'plan'])

function mappedSuffix (section?: string): string {
  const key = (section ?? '').trim().toLowerCase()
  if (Object.prototype.hasOwnProperty.call(SECTION_PATH, key)) return SECTION_PATH[key]
  return key ? `/${encodeURIComponent(key)}` : ''
}

/** The account page URL on `accounts.muon3d.com` (or the e2e accounts host). */
export function accountsHostAccountUrl (
  section?: string,
  location: Pick<Location, 'origin'> = window.location
): string {
  return `${accountsOrigin(location)}/account${mappedSuffix(section)}`
}

/**
 * Where a Control account link should go: `accounts.muon3d.com/account` when
 * cut over and the accounts host has that section, else Control's `/account`.
 * A section the accounts host does not have (or does not know) stays in
 * Control rather than landing on its NotFound page.
 */
export function accountPageUrl (
  section?: string,
  location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location
): string {
  const key = (section ?? '').trim()
  const sectionKey = key.toLowerCase()
  if (accountsSignInEnabled(location) &&
      !CONTROL_ONLY_SECTIONS.has(sectionKey) && Object.prototype.hasOwnProperty.call(SECTION_PATH, sectionKey)) {
    return accountsHostAccountUrl(section, location)
  }
  return key ? `/account/${key}` : '/account'
}

/** True when Control's account links target the separate accounts host instead of vue-router. */
export function accountLinksExternal (
  location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location
): boolean {
  return accountsSignInEnabled(location)
}

/**
 * Where sign-up is: in Control, not on the accounts host (whose `/signup` is
 * still its NotFound placeholder). Control's sign-in page offers creating an
 * account, so that is the local URL to hand a caller that needs one.
 */
export function accountsSignUpUrl (
  // Kept for callers that pass their location; the URL is local either way.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _location: Pick<Location, 'origin'> = window.location
): string {
  return '/sign-in'
}
