// Account management always uses the accounts host. Control keeps only its product settings.
import { ACCOUNTS_ORIGIN, accountsOrigin } from '@/services/muon-cloud/accounts'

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
const CONTROL_ONLY_SECTIONS = new Set(['library', 'plan', 'appearance'])

/**
 * Whether `/account/<section>` is a page only Control has, so the cut-over must not redirect it (KAN-9756).
 * `appearance` is one: the accounts host sends it back to Control, so redirecting it would loop.
 */
export function accountSectionStaysInControl (section?: string): boolean {
  const key = (section ?? '').trim().toLowerCase()
  return CONTROL_ONLY_SECTIONS.has(key)
}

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

export function accountPageUrl (
  section?: string,
  location: Pick<Location, 'origin'> = window.location
): string {
  if (section && accountSectionStaysInControl(section)) return `/settings/${section.trim().toLowerCase()}`
  return accountsSectionRedirectUrl(section, location)
}

/**
 * The accounts-host URL a Control `/account/<section>` goes to (KAN-9664). Only sections the accounts host has
 * a page for map to it; an unknown section, or one it has no page for, goes to `/account`.
 */
export function accountsSectionRedirectUrl (
  section?: string,
  location: Pick<Location, 'origin'> = window.location
): string {
  const key = (section ?? '').trim().toLowerCase()
  const known = Object.prototype.hasOwnProperty.call(SECTION_PATH, key) && !CONTROL_ONLY_SECTIONS.has(key)
  return accountsHostAccountUrl(known ? key : '', location)
}

/**
 * The accounts-host page an emailed link opens (KAN-9664). The one-time token goes in the fragment, which the
 * browser never sends to a server or a log, and not in the query. No token, no fragment.
 */
export function accountsEmailLinkUrl (
  page: 'verify-email' | 'reset-password',
  token: unknown,
  location: Pick<Location, 'origin'> = window.location
): string {
  const value = Array.isArray(token) ? token[0] : token
  const base = `${accountsOrigin(location)}/${page}`
  return typeof value === 'string' && value !== '' ? `${base}#token=${encodeURIComponent(value)}` : base
}

/** Where Control's `/admin` goes: admin.muon3d.com is canonical (KAN-9664). */
export const ADMIN_URL = 'https://admin.muon3d.com'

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
