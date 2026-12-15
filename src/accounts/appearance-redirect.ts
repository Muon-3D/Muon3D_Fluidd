import { carriedQueryAndHash } from '@/services/account/redirect-suffix'
import { controlOrigin } from './services/links'

export function appearanceUrl (to: { path: string, fullPath: string }) {
  return `${controlOrigin()}/settings/appearance${carriedQueryAndHash(to)}`
}
