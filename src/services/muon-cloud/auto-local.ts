/**
 * KAN-14567. An address answering HTTP can still lose every socket. Keep the page on its working
 * connection until a separate socket has answered twice, on either side of the longest observed drop.
 * Nothing here binds a page transport, subscribes, asks for a token, or sends a printer command.
 */
import type { InstanceConfig } from '@/store/config/types'
import type { PrinterSocket, PrinterTransport } from '@/services/managed-transport/types'
import { networkState } from '@/services/connection/network'
import { noteDifferentPrinter } from './activate'
import { compareIdentity, verifyLocalIdentity } from './identity-check'
import { switchBusy } from './switch-busy'

/**
 * KAN-14567: a cancelled handshake can hold back the stop's own socket to that host.
 * Only Chromium proved same-host delivery. Require its exact engine brand in UA Client
 * Hints. Compatibility strings (including Chrome on iOS) and missing hints prove nothing.
 */
export function canTrialLanBesideLive (): boolean {
  const hints = (globalThis.navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } } | undefined)?.userAgentData
  return Array.isArray(hints?.brands) && hints.brands.some(entry => entry?.brand === 'Chromium')
}

const LIVE_FOR_MS = 12_000
const ANSWER_MS = 4_000

type Candidate = InstanceConfig | (PrinterTransport & { addr?: string })
type Check = () => boolean

/** Only the expected key, at the very origin the page would open. Activation checks it again. */
async function openProbe (id: string, candidate: Candidate, wanted: Check, signal: AbortSignal): Promise<PrinterSocket | null> {
  if ('openWebSocket' in candidate) {
    // WebTransport is already pinned. Check who answered on that session, as on the eventual open.
    const reply = await candidate.fetch('/server/muon/identity')
    if (!reply.ok) return null
    const body = await reply.json()
    const identity = compareIdentity(body?.result ?? body, [id])
    if (!wanted()) return null
    if (identity.verdict === 'mismatch' && candidate.addr) {
      noteDifferentPrinter('the printer', id, candidate.addr, identity.foundId, identity.foundName, true)
    }
    if (identity.verdict !== 'match') return null
    return candidate.openWebSocket('/websocket')
  }
  const api = new URL(candidate.apiUrl)
  if (api.protocol !== 'https:' && !(api.protocol === 'http:' && location.protocol === 'http:')) return null
  const url = api.origin.replace(/^http/, 'ws') + '/websocket'
  if (candidate.apiUrl.replace(/\/$/, '') !== api.origin || candidate.socketUrl !== url) return null
  const identity = await verifyLocalIdentity(api.origin, [id], undefined, undefined, signal)
  if (!wanted()) return null
  // KAN-9809 still applies to a background check. Retire the stale address quietly.
  if (identity.verdict === 'mismatch') noteDifferentPrinter(candidate.name, id, api.hostname, identity.foundId, identity.foundName, true)
  if (identity.verdict !== 'match') return null
  return new WebSocket(url)
}

/**
 * The trial stays open until the final check immediately before takeover. Losing it, a newer choice,
 * a busy printer or a change of network cancels the move. A late dial only closes its own socket.
 */
export async function tryLocalUpgrade (
  id: string, candidate: Candidate, move: AbortController, current: Check, take: (ready: Check) => Promise<boolean>
): Promise<boolean> {
  if (!canTrialLanBesideLive()) return false
  let socket: PrinterSocket | null = null
  let timer: ReturnType<typeof setTimeout>
  let ended = false
  let finish: (proven: boolean) => void
  const result = new Promise<boolean>(resolve => { finish = resolve })
  const { signal } = move
  // An interruption says nothing about LAN. Only a failed or lost socket earns a longer wait.
  const interrupt = () => move.abort()
  const wanted = () => {
    if (!ended && (!current() || !networkState.online || switchBusy())) interrupt()
    return !ended && !signal.aborted
  }
  const ready = () => wanted() && socket?.readyState === 1
  function cancel () {
    if (ended) return
    ended = true
    clearTimeout(timer)
    finish(false)
    socket?.close()
    socket = null
  }
  if (!wanted()) return false
  // A browser can serialize handshakes to one host. Release this one's slot on a press, even mid-dial.
  signal.addEventListener('abort', cancel)
  const watch = setInterval(() => { if (!wanted()) cancel() }, 1000)
  try {
    timer = setTimeout(cancel, ANSWER_MS)
    openProbe(id, candidate, wanted, signal).then(opened => {
      if (!opened) return cancel()
      if (ended) return opened.close()
      socket = opened
      let awaiting = 0
      const ask = (id: number) => {
        if (!ready()) return cancel()
        awaiting = id
        clearTimeout(timer)
        timer = setTimeout(cancel, ANSWER_MS)
        try { opened.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'server.info' })) } catch { cancel() }
      }
      opened.addEventListener('close', cancel)
      opened.addEventListener('error', cancel)
      opened.addEventListener('message', event => {
        if (!awaiting || ended) return
        let reply
        try { reply = JSON.parse(event.data) } catch { return }
        if (reply?.id !== awaiting) return
        if (!ready() || reply.error || typeof reply.result?.klippy_state !== 'string') return cancel()
        clearTimeout(timer)
        if (awaiting === 1) timer = setTimeout(() => ask(2), LIVE_FOR_MS)
        else finish(true)
        awaiting = 0
      })
      if (opened.readyState === 1) ask(1)
      else if (opened.readyState === 0) opened.addEventListener('open', () => ask(1))
      else cancel()
    }).catch(cancel)
    if (!await result || !ready()) return false
    clearInterval(watch)
    return await take(ready)
  } finally {
    cancel()
    signal.removeEventListener('abort', cancel)
    clearInterval(watch)
  }
}
