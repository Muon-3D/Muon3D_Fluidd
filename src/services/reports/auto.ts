/**
 * Automatic crash reports (E07 SPEC 5.1.6): when something in Control breaks, one small anonymous event says what
 * broke and which version. Exactly the fields of the console's crash shape, no Authorization header, no cookies from
 * `fetch`, at most one per signature and five per page load. Never the console lines, the note, the printer or the
 * pre-fault buffer (ADR Decision 6): those leave only in a report the person sends.
 */
import Vue from 'vue'
import { cloudFeatureEnabled } from '@/services/flags'
import { cloudBaseUrl } from '@/services/muon-cloud/api'
import { controlChannel, controlVersion, platformString } from './env'
import { faultFromCrash } from './prefault'
import { autoReportsOn } from './privacy'
import { signatureOf } from './signature'

export const MAX_AUTO_PER_PAGE = 5

export interface CrashEvent {
  kind: 'crash';
  signature: string;
  version: string;
  platform: string;
  surface: 'control';
  channel: 'beta' | 'stable';
}

const sent = new Set<string>()
let warned = false

/**
 * With automatic reports off, a crash is not sent: it waits here for the person's answer ("Send this report?", shown
 * by `CrashPrompt.vue`). One at a time, at most once per signature per page load, inside the same five-per-load cap.
 */
export const crashPrompt = Vue.observable({ queue: [] as CrashEvent[] })

/** For tests. */
export function resetAuto () {
  sent.clear()
  warned = false
  crashPrompt.queue = []
}

function warnOnce () {
  if (warned) return
  warned = true
  console.warn('[reports] E_AUTO_SEND')
}

export function crashEvent (area: string, err: unknown): CrashEvent {
  return {
    kind: 'crash',
    signature: signatureOf(area, err).signature,
    version: controlVersion().slice(0, 64),
    platform: platformString().slice(0, 64),
    surface: 'control',
    channel: controlChannel()
  }
}

/**
 * Reports a failure. The pre-fault buffer is frozen first, whatever the switch says: it is for a report the person may
 * still send by hand. With the switch off the crash is queued for the prompt instead. Returns whether an event was sent.
 */
export function reportAuto (area: string, err: unknown): boolean {
  if (!cloudFeatureEnabled('VITE_CONTROL_REPORTS')) return false
  try {
    faultFromCrash(signatureOf(area, err).signature)
    const event = crashEvent(area, err)
    if (sent.has(event.signature) || sent.size >= MAX_AUTO_PER_PAGE) return false
    sent.add(event.signature)
    if (!autoReportsOn()) {
      crashPrompt.queue = [...crashPrompt.queue, event]
      return false
    }
    sendCrashEvent(event)
    return true
  } catch {
    warnOnce()
    return false
  }
}

/** Posts one crash event, and nothing else. */
export function sendCrashEvent (event: CrashEvent): void {
  const url = `${cloudBaseUrl()}/v1/reports`
  const body = JSON.stringify(event)
  let queued = false
  try {
    queued = typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }))
  } catch { /* fall back below */ }
  if (!queued) {
    fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true, credentials: 'omit' })
      .catch(warnOnce)
  }
}

/** The answer to the prompt for the crash at the head of the queue: Send posts that one event; Not now sends nothing. */
export function answerCrashPrompt (send: boolean): void {
  const event = crashPrompt.queue[0]
  if (!event) return
  crashPrompt.queue = crashPrompt.queue.slice(1)
  if (!send) return
  try {
    sendCrashEvent(event)
  } catch {
    warnOnce()
  }
}
