import { currentOpenGeneration } from '@/services/printer-pages/generation'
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

/** Keep only the latest notification from each source. A newer open replaces the whole request. */
type Look = () => unknown
const waiting = new Map<string | object, Look>()
let resuming: Promise<void> | undefined

export function cancelSetupLook (source: string | object) {
  waiting.delete(source)
}

export function holdForSetup (source: string | object, look: Look, action?: ConnectionAction): boolean {
  waiting.delete(source)
  if (!setupHolds(action)) return false
  const at = currentOpenGeneration()
  waiting.set(source, () => at === currentOpenGeneration() && look())
  return true
}

/** Called by the banner's clock. Each look reads the page again and may itself start an open. */
export function resumeAfterSetup (busy: () => boolean) {
  if (!resuming && waiting.size) resuming = resume(busy).finally(() => { resuming = undefined })
  return resuming
}

async function resume (busy: () => boolean) {
  for (const [source, look] of waiting) {
    if (setupHolds() || busy()) break
    waiting.delete(source)
    await look()
  }
}
