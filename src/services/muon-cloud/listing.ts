import i18n from '@/plugins/i18n'
import type { CloudNearbyPrinter } from './discovery'
import { isPrivateAddress } from './private-address'
import { triesOf } from './secure-tries'

export type LocalAccess = PermissionState | 'unknown' | null

export function listingText (key: 'moved' | 'internet' | 'checking' | 'silent' | 'blocked' | 'permission' | 'unsupported' | 'unsaved' | 'hotspot' | 'help' | 'title', name = ''): string {
  return i18n.t(`app.listing.${key}`, { name }).toString()
}

/** A shared internet connection suggests routes. Only this browser's replies establish local presence. */
export function listingAnswered (row: Partial<CloudNearbyPrinter>): boolean {
  if (!row.printerId) return false
  const { here, lan, name } = triesOf(row.printerId)
  return row.identityCheck === 'answered' || !!row.setup || here === 'yes' || lan === 'up' || name === 'reached'
}

export function listingLimit (id: string, access?: LocalAccess): string | null {
  if (access === 'denied' || triesOf(id).name === 'blocked') return listingText('blocked')
  if (access === 'prompt') return listingText('permission')
  if (access === 'unknown') return listingText('unsupported')
  return null
}

export function listingLabel (row: CloudNearbyPrinter, access?: LocalAccess): string {
  const { here, lan, name } = triesOf(row.printerId)
  if (access === 'denied' || name === 'blocked') return listingText('blocked')
  if (row.identityCheck === 'checking' || name === 'asking' || lan === 'asking' || here === 'asking') return listingText('checking')
  const failed = row.identityCheck === 'silent' || here === 'no' || lan === 'failed' || name === 'unreachable' || name === 'late'
  return listingLimit(row.printerId, access) ?? listingText(failed ? 'silent' : 'checking')
}

/** These ranges are also ordinary LANs. Neither silence nor another printer answering proves a different network. */
export function hotspotPossible (addresses: string[]): boolean {
  return addresses.some(a => isPrivateAddress(a) && /^(?:192\.168\.(?:137|43|2)|172\.20\.10)\./.test(a))
}
