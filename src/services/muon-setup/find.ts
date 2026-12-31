import Vue from 'vue'
import { discoveryState, isOwnHotspot, localNetworkPermission, setupIdentity, type CloudNearbyPrinter } from '@/services/muon-cloud/discovery'
import { lnaSupported, plainUrl } from '@/services/muon-cloud/ways-in'
import { isPrivateAddress } from '@/services/muon-cloud/private-address'
import { printerName } from '@/services/secure-origin'

export interface SetupTarget {
  id: string
  name: string
  origin: string
  /** The four characters its own set-up page is named by, '' when it said none. */
  suffix: string
}

/** KAN-14760: the QR prefix narrows the search. Only the full id and setup state from the same reply qualify. */
export async function findNewPrinters (prefix: string, signal?: AbortSignal, suffix = '', saved: string[] = []): Promise<SetupTarget[]> {
  if (prefix && !/^(?:[0-9a-f]{16}|[0-9a-f]{64})$/i.test(prefix)) return []
  const list = discoveryState.cloud
  // A printer-served page may already have discovered the target on this LAN.
  // Never let a LAN answer bypass a locked or linked service record.
  const local: CloudNearbyPrinter[] = []
  for (const lan of discoveryState.found) {
    if (!lan.endpointId || lan.link.phase === 'linked' || (lan.setup !== 'new' && lan.setup !== 'in_progress')) continue
    const printerId = lan.endpointId.toLowerCase()
    if (list.some(p => p.printerId.toLowerCase() === printerId)) continue
    local.push({ printerId, name: lan.name, model: '', linked: false, localAddrs: [lan.host] })
  }
  const skip = new Set(saved.map(id => id.toLowerCase()))
  const candidates = [...list, ...local].filter(p => !skip.has(p.printerId.toLowerCase()) && !p.linked && p.access !== 'locked' && p.access !== 'yours' &&
    /^[a-f0-9]{64}$/i.test(p.printerId) && p.printerId.toLowerCase().startsWith(prefix.toLowerCase()))
  const checked = await Promise.all(candidates.map(async p => {
    const id = p.printerId.toLowerCase()
    const secure = printerName(p.secureName)
    const address = p.localAddrs.find(a => isPrivateAddress(a) && !isOwnHotspot(a))
    const origin = secure ? 'https://' + secure : address && (location.protocol === 'http:' || lnaSupported()) ? plainUrl(address) : null
    if (!origin || signal?.aborted) return null
    Vue.set(p, 'identityCheck', 'checking')
    const identity = await setupIdentity(origin, signal).finally(() => {
      if (signal?.aborted && p.identityCheck === 'checking') Vue.delete(p, 'identityCheck')
    })
    if (signal?.aborted || list !== discoveryState.cloud || (!local.includes(p) && !list.includes(p))) return null
    if (identity === undefined) {
      if (p.identityCheck === 'checking') Vue.delete(p, 'identityCheck')
      return null
    }
    const matched = typeof identity?.endpoint_id === 'string' && identity.endpoint_id.toLowerCase() === id
    Vue.set(p, 'identityAt', Date.now())
    Vue.set(p, 'identityCheck', matched ? 'answered' : 'silent')
    const setup = identity?.setup
    if (!matched || (setup !== 'new' && setup !== 'in_progress')) {
      if (p.setup) Vue.delete(p, 'setup')
      return null
    }
    if (suffix && (typeof identity?.suffix !== 'string' || identity.suffix.toLowerCase() !== suffix.toLowerCase())) return null
    Vue.set(p, 'setup', setup)
    const said = typeof identity?.suffix === 'string' && /^[0-9a-f]{4}$/i.test(identity.suffix) ? identity.suffix.toLowerCase() : ''
    const name = typeof identity?.name === 'string' && identity.name.trim() ? identity.name.trim() : p.name
    return { id, name, origin, suffix: said }
  }))
  // Another identity may have kept us waiting through a network or account change.
  if (signal?.aborted || list !== discoveryState.cloud) return []
  return checked.filter((target): target is SetupTarget => target !== null)
}

// Home must never raise a local permission prompt or scan the network to classify a card.
const checked = new WeakSet<CloudNearbyPrinter[]>()
export async function checkNewPrinters (saved: string[]) {
  const list = discoveryState.cloud
  if (!list.length || checked.has(list) || document.hidden || location.protocol !== 'https:') return
  const access = await localNetworkPermission()
  if (list !== discoveryState.cloud || checked.has(list)) return
  discoveryState.lanAccess = access
  if (access !== 'granted') return
  checked.add(list)
  await findNewPrinters('', undefined, '', saved)
}
