/**
 * Whether the printer with a saved entry's own key answers after all (KAN-13412). An https page judges by lists alone that it
 * "answers nowhere", so before a "Yes" writes anything, that key itself is asked once: at its secure name, whose certificate
 * belongs to it; over WebTransport, where its pinned certificate does; and through the account that holds it. Never at a plain
 * address, where anything can say anything. Whoever answers there is that printer, so it is not the one with the new key.
 */
import type { DirectoryEntry } from './directory'
import { discoveryState, lanFetch, refreshCloudNearby } from './discovery'
import { compareIdentity } from './identity-check'
import { keyOf } from './new-key'
import { savedSecureName } from './saved-address'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { cloudPrinterConnection, cloudState, refreshPrinters } from './state'
import { dialLanPrinter, realWtDeps, wtTargetById } from './wt-route'

export const ASK_OLD_KEY_MS = 3000
const WHO = '/server/muon/identity'

async function names (response: Response, id: string): Promise<boolean> {
  const body = await response.json()
  return compareIdentity(body?.result ?? body, [id]).verdict === 'match'
}

export function oldKeyAnswers (older: DirectoryEntry, ms = ASK_OLD_KEY_MS): Promise<boolean> {
  const id = keyOf(older)
  const over = new AbortController()
  const secure = [savedSecureName(older.saved), secureNameOf(older.cloud), secureNameOf({ secure_name: older.beside?.secureName })]
  const ways: Array<() => Promise<boolean>> = [
    ...[...new Set(secure)].filter((name): name is string => !!name).map(name => async () => {
      const response = await lanFetch(`https://${name}${WHO}`, { mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: over.signal })
      // Locked, it says no name: its certificate has.
      return [401, 403].includes(response.status) || (response.ok && await names(response, id))
    }),
    async () => {
      await refreshCloudNearby()
      if (discoveryState.cloud.some(p => p.printerId.toLowerCase() === id)) return true
      const target = wtTargetById(id)
      const session = target && await dialLanPrinter(id, target, realWtDeps)
      session?.close()
      return !!session
    },
    ...(older.cloud
      ? [
          async () => {
            await refreshPrinters()
            return !!cloudState.printers.find(p => p.id.toLowerCase() === id)?.online
          },
          async () => await names(await (await cloudPrinterConnection(older.cloud!.id)).fetch(WHO, { signal: over.signal }), id)
        ]
      : [])
  ]
  return new Promise(resolve => {
    const end = (answers: boolean) => {
      clearTimeout(timer)
      over.abort()
      resolve(answers)
    }
    const timer = setTimeout(end, ms, false)
    let left = ways.length
    for (const way of ways) way().catch(() => false).then(yes => { if (yes || !--left) end(yes) })
  })
}
