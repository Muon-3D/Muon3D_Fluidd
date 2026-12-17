import { CONTROL_URL } from './links'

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
