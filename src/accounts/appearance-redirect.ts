import { carriedQueryAndHash } from '@/services/account/redirect-suffix'
import { controlOrigin } from './services/control-origin'

export function appearanceUrl (to: { path: string, fullPath: string }) {
  return `${controlOrigin()}/settings/appearance${carriedQueryAndHash(to)}`
}
