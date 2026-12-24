import type { ModelsOpen } from './vendor/printer-client/bridge/protocol'
import type { Preparation } from './handover'

/**
 * The slicer's file message (muon3d-slicer docs/deep-link.md): models with the
 * filament to slice them for and whether to run Auto slice on them, posted to
 * its frame. The slicer takes it only from the page that frames it, at an
 * origin it allows, and says at once that it has them; what comes of them
 * shows in the slicer. It never prints: a print is asked for from the
 * slicer's own button, and Control's checks come first, as for any print.
 */
export const OPEN_MODELS = 'muon3d.slicer.openModels'
export const ACCEPTED = 'muon3d.slicer.accepted'

/**
 * How long the slicer has to say it has them: it answers as it hears, but its
 * page may be busy opening. Files it would refuse never get this far
 * (handover.ts modelsOpenData).
 */
const ACCEPT_WAIT_MS = 10_000

export interface PreparedTarget {
  frame: Window;
  /** The slicer's origin: the message goes there only, and only its answer counts. */
  origin: string;
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  waitMs?: number;
}

function requestId (): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
}

/** Sends the models; true once the slicer says it has them. */
export function sendPrepared ({ frame, origin, target = window, waitMs = ACCEPT_WAIT_MS }: PreparedTarget, open: ModelsOpen, how: Preparation): Promise<boolean> {
  const id = requestId()
  return new Promise((resolve) => {
    const done = (taken: boolean) => {
      clearTimeout(timer)
      target.removeEventListener('message', onMessage as EventListener)
      resolve(taken)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame || event.origin !== origin) return
      const data = event.data as { type?: unknown, version?: unknown, requestId?: unknown } | null
      if (data?.type === ACCEPTED && data.version === 1 && data.requestId === id) done(true)
    }
    const timer = setTimeout(() => done(false), waitMs)
    target.addEventListener('message', onMessage as EventListener)
    frame.postMessage(
      { type: OPEN_MODELS, version: 1, requestId: id, files: open.files, filament: how.filament, auto: how.auto },
      origin,
      open.files.map(f => f.bytes as ArrayBuffer)
    )
  })
}
