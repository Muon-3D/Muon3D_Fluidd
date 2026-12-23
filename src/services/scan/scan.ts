/**
 * "Scan for printers" (KAN-5409).
 *
 * A browser cannot scan a LAN or browse mDNS, and an https page cannot fetch http printers. This is the
 * closest real thing, with no typing, from ONE click. It runs three sources in parallel:
 *
 * - Cloud: the account's printers (each with its own secure name) and the console's same-network list
 *   (printers that connect from this browser's public address, with their own secure name once they hold a
 *   certificate). Each secure name is probed over https
 *   (the existing probe and marker check, names under our zone only, no credentials sent). A printer that
 *   answers is "On this network (secure)" and opens over https in the same tab.
 * - Bluetooth: the chooser, when the browser has Web Bluetooth. It needs a user gesture, so the click that
 *   starts the scan must reach `runScan` before any await: Bluetooth is started first, synchronously.
 * - No printer's own address is ever offered (KAN-5459): one that does not answer securely is in the printer list.
 *
 * Every part has a time limit and a failure in one never stops the others. The state is passed in so a
 * test can read it; the page passes a Vue observable.
 */
import { LNA_PREPROMPT } from '@/services/muon-cloud/direct-address'
import { WT_ASK_MS } from '@/services/managed-transport/webTransport'
import { secureNameOf } from '@/services/secure-origin/hosted'
import type { CloudNearbyPrinter } from '@/services/muon-cloud/discovery'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { CLOUD_ACCOUNT, CLOUD_NEARBY, OFFLINE_WHY, SCAN_TIMEOUT_MS, newScanState, LAN_BLOCKED_WHY, LAN_UNANSWERED_WHY, type ScanAccountPrinter, type ScanState } from './text'

export * from './text'

export interface ScanDeps {
  /** The account's printers; `[]` when signed out. Rejects when the console cannot be reached. */
  accountPrinters: () => Promise<ScanAccountPrinter[]>;
  /** The console's same-network list. Rejects when the console cannot be reached. */
  nearby: () => Promise<CloudNearbyPrinter[]>;
  /** Whether this browser reaches `https://<name>` and it answers as a Muon printer. */
  reach: (secureName: string) => Promise<boolean>;
  /**
   * For a printer the same-network list offers WebTransport for (KAN-9628): whether a session to it sets up. Absent
   * where this browser has none.
   */
  reachLan?: (printer: CloudNearbyPrinter) => Promise<boolean>;
  /** The browser's local network permission, which `reachLan` may raise the question for. */
  permission?: () => Promise<string>;
  /** Opens the Bluetooth chooser; null when this browser cannot. Must be called from the click. */
  bluetooth: (() => Promise<NearbyPrinter | null>) | null;
  /** Why Bluetooth cannot be used here, when `bluetooth` is null. */
  bluetoothUnavailable?: string | null;
  /** The limit for each cloud request and probe, ms. */
  timeoutMs?: number;
  /** The name this page is served from. */
  pageHost?: string;
}

/** `work`, or a throw once `ms` passes. */
function limited<T> (work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('timed out')), ms) })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

async function scanCloud (deps: ScanDeps, st: ScanState) {
  const ms = deps.timeoutMs ?? SCAN_TIMEOUT_MS
  st.cloud = 'running'
  const [accounts, nearby] = await Promise.allSettled([
    limited(deps.accountPrinters(), ms),
    limited(deps.nearby(), ms)
  ])
  if (accounts.status === 'rejected' && nearby.status === 'rejected') {
    st.cloud = 'skipped'
    st.cloudWhy = OFFLINE_WHY
    return
  }
  const mine = accounts.status === 'fulfilled' ? accounts.value : []
  const beside = nearby.status === 'fulfilled' ? nearby.value : []
  if (accounts.status === 'fulfilled') st.tried.push(CLOUD_ACCOUNT)
  if (nearby.status === 'fulfilled') st.tried.push(CLOUD_NEARBY)

  // Only names under our zone are ever probed (secureNameOf), each once, all at the same time.
  const seen = new Set<string>()
  // Account printers first, then the same-network list's own `secure_name` (KAN-5459): a printer the person does
  // not own, or signed out, is probed the same way. The same name is probed once.
  const candidates = [
    ...mine.map(p => ({ id: p.id, name: p.name, secureName: secureNameOf(p) })),
    ...beside.map(p => ({ id: p.printerId, name: p.name, secureName: secureNameOf({ secure_name: p.secureName }) }))
  ].flatMap(c => {
    if (!c.secureName || seen.has(c.secureName)) return []
    seen.add(c.secureName)
    return [{ id: c.id, name: c.name, secureName: c.secureName }]
  })
  // KAN-12812: the first probe raises the browser's question, so it is explained before it, and then waited for.
  const probes = candidates.length > 0 || (!!deps.reachLan && beside.some(p => p.wt))
  const asking = probes && (await deps.permission?.()) === 'prompt'
  if (asking) {
    st.lanWhy = LNA_PREPROMPT
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  const wait = asking ? ms + WT_ASK_MS : ms
  const reached = new Set<string>()
  await Promise.all(candidates.map(async c => {
    const ok = await limited(deps.reach(c.secureName), wait).catch(() => false)
    if (!ok) return
    reached.add(c.id.toLowerCase())
    st.secure.push({ id: c.id, name: c.name, secureName: c.secureName, url: `https://${c.secureName}/` })
  }))
  // The secure way without a name (KAN-9628), for one the name did not reach: it has none, or this network hides it.
  if (deps.reachLan) {
    const rest = beside.filter(p => !reached.has(p.printerId.toLowerCase()))
    await Promise.all(rest.map(async p => {
      if (!await limited(deps.reachLan!(p), wait).catch(() => false) || reached.has(p.printerId.toLowerCase())) return
      reached.add(p.printerId.toLowerCase())
      const secureName = secureNameOf({ secure_name: p.secureName })
      st.secure.push({ id: p.printerId, name: p.name, secureName, url: secureName ? `https://${secureName}/` : '' })
    }))
  }
  if (asking) {
    const after = await deps.permission!()
    st.lanWhy = after === 'denied' ? LAN_BLOCKED_WHY : after === 'prompt' ? LAN_UNANSWERED_WHY : null
  }
  st.secure.sort((a, b) => a.name.localeCompare(b.name))

  st.cloud = 'done'
}

async function scanBluetooth (deps: ScanDeps, st: ScanState, started: Promise<NearbyPrinter | null> | null) {
  if (!started) {
    st.bluetooth = 'skipped'
    st.bluetoothWhy = deps.bluetoothUnavailable ?? "This browser can't use Bluetooth."
    return
  }
  st.bluetooth = 'running'
  try {
    st.heard = await started
    st.tried.push('Bluetooth')
  } catch {
    st.heard = null
  }
  st.bluetooth = 'done'
}

/**
 * Runs the scan. Bluetooth is started before anything else and synchronously, so the chooser opens inside
 * the click that called this. Resolves when every part has finished; `st` is updated as results arrive.
 */
export async function runScan (deps: ScanDeps, st: ScanState = newScanState()): Promise<ScanState> {
  const bluetooth = deps.bluetooth ? deps.bluetooth() : null
  Object.assign(st, newScanState(), { phase: 'scanning' as const })
  await Promise.all([
    scanCloud(deps, st).catch(() => {
      st.cloud = 'skipped'
      st.cloudWhy = OFFLINE_WHY
    }),
    scanBluetooth(deps, st, bluetooth)
  ])
  // In a fixed order, whichever part finished first.
  const order = [CLOUD_ACCOUNT, CLOUD_NEARBY, 'Bluetooth']
  st.tried.sort((a, b) => order.indexOf(a) - order.indexOf(b))
  st.phase = 'done'
  return st
}
