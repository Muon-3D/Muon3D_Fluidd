import router from '@/router'
import { isPrinterPage, isSetupPage, setupStopForKey } from './stop-key'

export type ConnectionAction = 'move' | 'reconnect' | 'press'

/**
 * The Bluetooth window registers its stop from the moment it appears, even before it has a link.
 * A printer page underneath it still needs its own connection, including after a loss.
 */
export function setupHolds (action: ConnectionAction = 'move'): boolean {
  if (action === 'press') return false
  const route = router.currentRoute
  return isSetupPage(route?.name) || (!!setupStopForKey()?.overPage && (action !== 'reconnect' || !isPrinterPage(route)))
}
