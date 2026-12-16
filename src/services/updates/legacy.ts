import Vue from 'vue'

// Socket sends have no acknowledgement. Keep the original deadline across
// same-tab reloads, allowing a retry if the next minute's poll never answers.
const storageKey = 'muon3d.update.legacyStarts'
const timeout = 90_000
interface PendingStart {
  printer: string
  version: string | null
  expiresAt: number
}

export const legacyStarts = Vue.observable({ pending: [] as PendingStart[] })

function save () {
  try {
    if (legacyStarts.pending.length) sessionStorage.setItem(storageKey, JSON.stringify(legacyStarts.pending))
    else sessionStorage.removeItem(storageKey)
  } catch { /* Storage unavailable: keep the in-memory guard. */ }
}

function remove (request: PendingStart) {
  const index = legacyStarts.pending.indexOf(request)
  if (index < 0) return
  legacyStarts.pending.splice(index, 1)
  save()
}

function track (request: PendingStart) {
  legacyStarts.pending.push(request)
  setTimeout(() => remove(request), request.expiresAt - Date.now())
}

function restore () {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return
    const requests = JSON.parse(raw)
    const now = Date.now()
    if (Array.isArray(requests)) {
      for (const request of requests) {
        if (typeof request?.printer === 'string' && (typeof request.version === 'string' || request.version === null) &&
          Number.isFinite(request.expiresAt) && request.expiresAt > now && request.expiresAt <= now + timeout) track(request)
      }
    }
    save()
  } catch { /* Ignore unreadable storage. */ }
}

restore()

export function legacyPending (printer: string, version: string | null) {
  return legacyStarts.pending.some(p => p.printer === printer && p.version === version)
}

export function awaitLegacyStart (printer: string, version: string | null) {
  if (legacyPending(printer, version)) return
  track({ printer, version, expiresAt: Date.now() + timeout })
  save()
}

export function confirmLegacyStart (printer: string, version: string | null) {
  const request = legacyStarts.pending.find(p => p.printer === printer && p.version === version)
  if (request) remove(request)
}
