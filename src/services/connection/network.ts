import Vue from 'vue'
import { cloudUnreachable } from '@/services/muon-cloud/outage'
import { mayTrySecureName } from '@/services/secure-origin/hosted'

/**
 * Whether this device has a network at all, and what to do when it comes back
 * (KAN-9446). A dropped laptop network is not the printer's fault: pages say so,
 * probing waits, and the first sign of the network returning reconnects at once.
 */
export const networkState = Vue.observable({
  /** navigator.onLine, kept by the window's online and offline events. */
  online: typeof navigator === 'undefined' || navigator.onLine !== false,
  /** Requests that failed with no answer at all since the last one that got one. */
  errors: 0
})

type Listener = () => void
const listeners = new Set<Listener>()

/** Runs `fn` when the network is back. Returns the way to stop. */
export function onNetworkBack (fn: Listener): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function fire () {
  for (const fn of [...listeners]) {
    try { fn() } catch { /* one listener's trouble must not stop the others */ }
  }
}

/** A request failed with no answer: a TypeError (fetch), "Network Error", ERR_NETWORK, no response. */
export function isNetworkError (error: unknown): boolean {
  if (error instanceof TypeError) return true
  const e = error as { code?: string, message?: string, response?: unknown, isAxiosError?: boolean } | null
  if (!e || typeof e !== 'object') return false
  if (e.code === 'ERR_NETWORK') return true
  if (/failed to fetch|network ?error/i.test(e.message ?? '')) return true
  return !!e.isAxiosError && !e.response && e.code !== 'ECONNABORTED' && e.code !== 'ERR_CANCELED'
}

export function noteNetworkError (): void {
  networkState.errors++
}

/** A request got an answer. After network errors that is the network coming back. */
export function noteNetworkAnswer (): void {
  if (networkState.errors === 0) return
  networkState.errors = 0
  fire()
}

/** No network on this device: the browser says so, or the service itself is out of reach too after network errors. */
export function deviceOffline (): boolean {
  if (!networkState.online) return true
  return networkState.errors > 0 && cloudUnreachable()
}

/** What to say instead of blaming the printer. */
export function offlineLine (): string {
  return mayTrySecureName() ? 'No internet connection on this device' : 'This device is offline'
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    networkState.online = true
    networkState.errors = 0
    fire()
  })
  window.addEventListener('offline', () => { networkState.online = false })
}
