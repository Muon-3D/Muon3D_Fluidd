import Vue from 'vue'

// A socket send has no acknowledgement. Keep the guard across Settings
// remounts, but allow a retry if even the next minute's poll never answers.
export const legacyStarts = Vue.observable({ pending: [] as { printer: string, version: string | null }[] })

export function legacyPending (printer: string, version: string | null) {
  return legacyStarts.pending.some(p => p.printer === printer && p.version === version)
}

export function awaitLegacyStart (printer: string, version: string | null) {
  const request = { printer, version }
  legacyStarts.pending.push(request)
  setTimeout(() => {
    const index = legacyStarts.pending.indexOf(request)
    if (index >= 0) legacyStarts.pending.splice(index, 1)
  }, 90_000)
}

export function confirmLegacyStart (printer: string, version: string | null) {
  const index = legacyStarts.pending.findIndex(p => p.printer === printer && p.version === version)
  if (index >= 0) legacyStarts.pending.splice(index, 1)
}
