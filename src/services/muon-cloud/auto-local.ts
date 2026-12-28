/**
 * KAN-14567. An address answering HTTP can still lose every socket. Keep the page on its working
 * connection until a separate socket has answered twice, on either side of the longest observed drop.
 * Nothing here binds a page transport, subscribes, asks for a token, or sends a printer command.
 */
import type { InstanceConfig } from '@/store/config/types'
import type { PrinterSocket, PrinterTransport } from '@/services/managed-transport/types'
import { networkState, onNetworkBack } from '@/services/connection/network'
import { onStopPressed } from '@/services/print-start/interrupt'
import { compareIdentity, verifyLocalIdentity } from './identity-check'
import { switchBusy } from './switch-busy'

const LIVE_FOR_MS = 12_000
const ANSWER_MS = 4_000

type Candidate = InstanceConfig | PrinterTransport
type Check = () => boolean

/** Only the expected key, at the very origin the page would open. Activation checks it again. */
async function openProbe (id: string, candidate: Candidate, wanted: Check): Promise<PrinterSocket | null> {
  if ('openWebSocket' in candidate) {
    // WebTransport is already pinned. Check who answered on that session, as on the eventual open.
    const reply = await candidate.fetch('/server/muon/identity')
    if (!reply.ok) return null
    const body = await reply.json()
    if (compareIdentity(body?.result ?? body, [id]).verdict !== 'match' || !wanted()) return null
    return candidate.openWebSocket('/websocket')
  }
  const api = new URL(candidate.apiUrl)
  if (api.protocol !== 'https:' && !(api.protocol === 'http:' && location.protocol === 'http:')) return null
  const url = api.origin.replace(/^http/, 'ws') + '/websocket'
  if (candidate.apiUrl.replace(/\/$/, '') !== api.origin || candidate.socketUrl !== url) return null
  const identity = await verifyLocalIdentity(api.origin, [id])
  if (identity.verdict !== 'match' || !wanted()) return null
  return new WebSocket(url)
}

/**
 * The trial stays open until the final check immediately before takeover. Losing it, a newer choice,
 * a busy printer or a change of network cancels the move. A late dial only closes its own socket.
 */
export async function tryLocalUpgrade (
  id: string, candidate: Candidate, signal: AbortSignal, current: Check, take: (ready: Check) => Promise<boolean>
): Promise<boolean> {
  let socket: PrinterSocket | null = null
  let timer: ReturnType<typeof setTimeout>
  let ended = false
  let finish: (proven: boolean) => void
  const result = new Promise<boolean>(resolve => { finish = resolve })
  const wanted = () => !ended && !signal.aborted && current() && networkState.online && !switchBusy()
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
  const offStop = onStopPressed(cancel)
  const offNetwork = onNetworkBack(cancel)
  const watch = setInterval(() => { if (!wanted()) cancel() }, 1000)
  try {
    timer = setTimeout(cancel, ANSWER_MS)
    openProbe(id, candidate, wanted).then(opened => {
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
    return await take(ready)
  } finally {
    cancel()
    signal.removeEventListener('abort', cancel)
    clearInterval(watch)
    offStop()
    offNetwork()
  }
}
