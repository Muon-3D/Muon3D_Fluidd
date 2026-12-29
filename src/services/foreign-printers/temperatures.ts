import { Globals } from '@/globals'
import { heaterHistory, heaterText, heaterWord, type Translator } from '@/services/heater'
import type { ForeignPrinterRecord, ForeignStatus, ForeignTemp, StatusListener } from './types'

// Direct adapters use the LAN socket's two quiet intervals.
const SILENCE_MS = 2 * Globals.SOCKET_PING_INTERVAL
const unavailable = (s: ForeignStatus) => s.state === 'error' || s.state === 'offline' || s.state === 'connecting'

/** A printer can send deltas or heartbeats for a steady reading. Expire only the display. */
export function trackTemperatures (publish: (status: ForeignStatus) => void): StatusListener {
  let last: ForeignStatus | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  return (status, source) => {
    const down = unavailable(status)
    const fresh = source === 'printer' && !down
    const tempsAt = fresh ? Date.now() : last?.tempsAt
    const tempsExpired = down || (!fresh && last?.tempsExpired !== false)
    last = { ...status, tempsAt, tempsExpired }
    if (fresh || tempsExpired) {
      clearTimeout(timer)
      if (status.temps.length && !tempsExpired) {
        timer = setTimeout(() => {
          if (!last) return
          last = { ...last, tempsExpired: true }
          publish(last)
        }, SILENCE_MS)
      }
    }
    publish(last)
  }
}

export function foreignTemperature (words: Translator, record: ForeignPrinterRecord, status: ForeignStatus, reading: ForeignTemp, now = Date.now(), showTarget = false): string {
  const { id, actual, target } = reading
  const at = status.tempsAt
  const old = unavailable(status) || status.tempsExpired || (at != null && now - at >= SILENCE_MS)
  if (!Number.isFinite(actual)) return '—'
  if (old) {
    const seen = at == null ? null : new Date(at)
    const date = seen && seen.toDateString() !== new Date(now).toDateString() ? seen.toLocaleDateString() + ' ' : ''
    const when = seen ? ` · ${date}${seen.toTimeString().slice(0, 8)}` : ''
    return `${heaterWord(words, 'old')} ${actual.toFixed(0)}°${when}`
  }
  if (target == null) return `${actual.toFixed(0)}°`
  const tile = heaterHistory(record).read(id, { temperature: actual, target }, status.state === 'printing')
  const text = heaterText(words, tile, 0)
  return showTarget ? text.withTarget : text.text
}
