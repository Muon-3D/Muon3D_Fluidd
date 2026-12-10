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
  online: typeof navigator === 'undefined' || navigator.onLine !== false
})

/** The device itself was out of reach (no network, or the hosted origin gone) and has not been heard since. */
let wasOffline = false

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

/**
 * A printer request failed with no answer. That alone is never "the network went": a LAN-only network
 * answers nothing for a printer that is off. It only matters when the device itself is out of reach.
 */
export function noteNetworkError (): void {
  if (deviceOffline()) wasOffline = true
}

/**
 * A request got an answer. That is "network returned" only for the first answer after the device itself was
 * offline; never after a single failed printer request (that reset the backoff on every open).
 */
export function noteNetworkAnswer (): void {
  if (!wasOffline || deviceOffline()) return
  wasOffline = false
  fire()
}

/**
 * No network on this device: the browser says so, or (on the hosted page) the hosted origin itself is out of
 * reach. A printer that fails on a LAN-only network is not the device being offline.
 */
export function deviceOffline (): boolean {
  if (!networkState.online) return true
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return mayTrySecureName() && cloudUnreachable()
}

/** What to say instead of blaming the printer. */
export function offlineLine (): string {
  return mayTrySecureName() ? 'No internet connection on this device' : 'This device is offline'
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    networkState.online = true
    wasOffline = false
    fire()
  })
  window.addEventListener('offline', () => {
    networkState.online = false
    wasOffline = true
  })
}
