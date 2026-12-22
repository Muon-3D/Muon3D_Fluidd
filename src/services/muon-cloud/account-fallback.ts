import { permissionRefused } from '@/services/managed-transport/refusal'
import { activateCloudPrinter } from './activate'
import { localSession } from './local-session'
import { cloudState } from './state'

/**
 * After the printer's own address refused a request that carried no Muon3D session (`localRefusal`, KAN-12536): that
 * says nothing about this person's access, so the account route is tried when the account holds the printer online.
 * Only a refusal of that route, which carries the session, is shown as "no access". Resolves false when there was
 * nothing to try (no id, the printer is not online in the account, or another open came meanwhile).
 *
 * The id and address are read by the caller before any await, so another open changing the active printer meanwhile
 * cannot send this to the wrong one.
 */
export async function tryAccountAfterLocalRefusal (o: { printerId: string | null | undefined, apiUrl: string | null | undefined, isCurrent: () => boolean }): Promise<boolean> {
  const id = o.printerId
  if (!id || !o.isCurrent() || !cloudState.printers.some(p => p.id === id && p.online)) return false
  await activateCloudPrinter(id).catch(error => {
    if (o.apiUrl && o.isCurrent() && permissionRefused(error)) {
      localSession.refused = { apiUrl: o.apiUrl, printerId: id }
    }
  })
  return true
}
