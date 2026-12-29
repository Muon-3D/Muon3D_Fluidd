import { Globals } from '@/globals'
import { heaterHistory, heaterText, heaterWord, type Translator } from '@/services/heater'
import type { ForeignPrinterRecord, ForeignStatus, ForeignTemp } from './types'

// Direct adapters use the LAN socket's two quiet intervals.
const SILENCE_MS = 2 * Globals.SOCKET_PING_INTERVAL
const unavailable = (s: ForeignStatus) => s.state === 'error' || s.state === 'offline' || s.state === 'connecting'

/** Adapter patches retain the same temps array on disconnect, socket open and camera updates.
 * Expire only the display. An open socket alone cannot revive an earlier report. */
export function trackTemperatures (publish: (status: ForeignStatus) => void) {
  let last: ForeignStatus | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  return (status: ForeignStatus) => {
    const fresh = last?.temps !== status.temps
    const tempsAt = fresh ? Date.now() : last?.tempsAt
    const tempsExpired = unavailable(status) || (!fresh && !!last?.tempsExpired)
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
