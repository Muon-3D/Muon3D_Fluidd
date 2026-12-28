export const PRIVACY_URL = '/legal/privacy'
export const TERMS_URL = '/legal/terms'
export const HELP_URL = 'https://control.muon3d.com/help'
export const HOME_URL = 'https://muon3d.com'
export const CONTROL_URL = 'https://control.muon3d.com'
export const FIND_PRINTER_URL = 'https://control.muon3d.com/'

// Ask Control's Printers route to open its finder. No account or printer identifiers.
export const MISSING_PRINTER_URL = FIND_PRINTER_URL + '?findPrinter=1'

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.test)$/

/**
 * Where Control is for this accounts host. Production (and any unknown host) is control.muon3d.com;
 * a local or e2e host (localhost, *.localhost, *.test) uses its own origin so a test never leaves the
 * machine; a staging build can name its Control with `VITE_CONTROL_URL`.
 */
export function controlOrigin (location: Pick<Location, 'origin' | 'hostname'> = window.location): string {
  const named = (import.meta.env.VITE_CONTROL_URL as string | undefined) || ''
  if (named !== '') return named.replace(/\/$/, '')
  if (LOCAL_HOST.test(location.hostname)) return location.origin
  return CONTROL_URL
}
