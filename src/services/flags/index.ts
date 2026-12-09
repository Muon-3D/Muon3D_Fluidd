/**
 * Build-time feature flags. Each is OFF unless its VITE_ variable is exactly
 * "true" when Control is built (or when vite starts, in development); nothing
 * in the browser can turn one on. With a flag off the feature is not drawn and
 * asks the printer for nothing.
 */
import { ownEndpoint, type HostConfigLike } from '@/util/own-endpoint'
import { isPrinterSecureOrigin } from '@/services/secure-origin'

const CONTROL_ORIGIN = 'https://control.muon3d.com'

function e2eOrigin (): string {
  return (import.meta.env.VITE_CONTROL_ACCOUNTS_E2E_ORIGIN as string | undefined) || ''
}

/**
 * Control home v3 (E05, D-13): true whenever Control is not served by a
 * printer (neither a printer's own origin via `ownEndpoint` nor a printer's
 * HTTPS secure origin). No build flag.
 */
export function controlHomeV3 (
  hostConfig: HostConfigLike | null | undefined,
  location: Pick<Location, 'origin' | 'protocol' | 'host' | 'hostname'> = window.location
): boolean {
  if (isPrinterSecureOrigin(location)) return false
  if (ownEndpoint(hostConfig, location) !== null) return false
  return true
}

/** What the search box, its palette and the shortcuts sheet call the command palette (Storyboard v3 frame 2.1). */
export function searchLabel (hostConfig: HostConfigLike | null | undefined): string {
  return controlHomeV3(hostConfig) ? 'Search printers, files and actions' : 'Search or run a command'
}

/**
 * Cloud-only build-time feature flag (SPEC 1.1): true only when
 * `import.meta.env[flag]` is exactly `"true"`, the origin is
 * `https://control.muon3d.com` (or `VITE_CONTROL_ACCOUNTS_E2E_ORIGIN`), and
 * not a printer secure origin.
 */
export function cloudFeatureEnabled (
  flag: string,
  location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location
): boolean {
  const env = import.meta.env as Record<string, unknown>
  if (env[flag] !== 'true') return false
  if (isPrinterSecureOrigin(location)) return false
  if (location.origin === CONTROL_ORIGIN) return true
  const e2e = e2eOrigin()
  return e2e !== '' && location.origin === e2e
}

export function helpEnabled (): boolean {
  if (cloudFeatureEnabled('VITE_CONTROL_HELP')) return true

  // E05-T02 currently checks the Accounts E2E origin. Help also accepts
  // the Control E2E origin defined in SPEC 8.0.
  const origin = import.meta.env.VITE_CONTROL_E2E_ORIGIN
  return import.meta.env.VITE_CONTROL_HELP === 'true' &&
    !!origin && window.location.origin === origin && !isPrinterSecureOrigin(window.location)
}

/**
 * History > "the year at a glance" (a contribution grid of days) and "the
 * spool" (a ring of the year), design-lab concepts A and C. Off by default.
 * Turn on with VITE_CONTROL_YEAR_SPOOL=true.
 */
export function yearSpoolEnabled (): boolean {
  return import.meta.env.VITE_CONTROL_YEAR_SPOOL === 'true'
}

/**
 * First paint (KAN-5929, design lab round 2 "loading"): while Control starts, a
 * rim that fills with the real start-up steps and the wordmark printed the way
 * an M1 prints it, in place of the plain loading bar. Off by default. Turn on
 * with VITE_CONTROL_FIRST_PAINT=true.
 */
export function firstPaintEnabled (): boolean {
  return import.meta.env.VITE_CONTROL_FIRST_PAINT === 'true'
}

export function orgConsoleEnabled (
  location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location
): boolean {
  return cloudFeatureEnabled('VITE_CONTROL_ORG', location)
}

export function fleetOwnerEnabled (
  location: Pick<Location, 'origin' | 'protocol' | 'hostname'> = window.location
): boolean {
  return cloudFeatureEnabled('VITE_CONTROL_FLEET_OWNER', location)
}
