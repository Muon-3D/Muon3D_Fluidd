/**
 * Where Control's account links point (E04-T24, V3-SPEC §1.5 / §6).
 *
 * When the accounts-host cut-over flag (`VITE_CONTROL_ACCOUNTS_SIGNIN`) is on
 * for this origin, account links go to `accounts.muon3d.com/account` (or the
 * configured e2e accounts host). Otherwise they keep pointing to Control's own
 * `/account` routes so existing Control flows and tests stay unchanged.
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

function mappedSuffix (section?: string): string {
  const key = (section ?? '').trim().toLowerCase()
  if (key in SECTION_PATH) return SECTION_PATH[key]
  return key ? `/${encodeURIComponent(key)}` : ''
}

/** The account page URL on `accounts.muon3d.com` (or the e2e accounts host). */
export function accountsHostAccountUrl (
  section?: string,
  location: Pick<Location, 'origin'> = window.location
): string {
  return `${accountsOrigin(location)}/account${mappedSuffix(section)}`
}

/** Where a Control account link should go: `accounts.muon3d.com/account` when cut over, else `/account`. */
export function accountPageUrl (
  section?: string,
  location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location
): string {
  if (accountsSignInEnabled(location)) {
    return accountsHostAccountUrl(section, location)
  }
  const key = (section ?? '').trim()
  return key ? `/account/${key}` : '/account'
}

/** True when Control's account links target the separate accounts host instead of vue-router. */
export function accountLinksExternal (
  location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location
): boolean {
  return accountsSignInEnabled(location)
}

/** Sign-up URL on the accounts host for Control. */
export function accountsSignUpUrl (
  location: Pick<Location, 'origin'> = window.location
): string {
  return `${accountsOrigin(location)}/signup?client=fluidd`
}
