/**
 * Opening a printer over Bluetooth goes on until its state is on the page (KAN-13413).
 *
 * What a person saw on 24 Dec 2026: chose Maple, the radio and the secure connection came up, and then nothing, for ten
 * seconds; the page had asked its first question five times and not one packet had come back. Then the link ended, and
 * they stood at the list with "(lost) closed". So whatever is lost or falls silent before the first state starts again
 * from the radio, on the same press. Only questions have gone out by then, never an action.
 */
import { bluetoothStep, errorWords } from './trace'
import { bluetoothProgress } from './progress'
import { requestRefused } from '@/services/managed-transport/refusal'
import { pairableRefusal } from './refusal'

/** When each printer was last heard on the link that is up; the link itself says so (link.ts). */
type LastHeard = () => number
const heard = new Map<string, LastHeard>()

export function noteLinkUp (printerId: string, lastHeardAt: LastHeard): () => void {
  const id = printerId.toLowerCase()
  heard.set(id, lastHeardAt)
  return () => { if (heard.get(id) === lastHeardAt) heard.delete(id) }
}

/** Not one packet this long after a question: a printer that is there acknowledges it at once, whatever it answers later. */
export const NO_WORD_MS = 3_000
/** A printer that has been heard since says something every 5 s, also while it is still starting and holds its answer. */
export const FELL_SILENT_MS = 8_000
/** No new start later than this after the press. */
export const START_OVER_WITHIN_MS = 30_000

/** The most goes of one press, and the breath before each: one that fails at once must not spin. */
export const ROUNDS = 6
export const ROUND_PAUSE_MS = 300

/** The printer is there no more, though its link has not said so. */
export class WentSilent extends Error {
  constructor () { super('The printer stopped answering over Bluetooth.') }
}

/** What went wrong has its own words and is an answer: the printer refused, is taken, is starting, or no radio link held. */
export const settled = <E extends Error>(error: E): E => Object.assign(error, { settled: true })
const isSettled = (error: unknown) => (error as { settled?: boolean } | null)?.settled === true

/** `asked`, given up as soon as the printer falls silent on the radio. An answer that only takes long is waited for. */
export function whileHeard<T> (printerId: string, asked: Promise<T>, signal?: AbortSignal): Promise<T> {
  const id = printerId.toLowerCase()
  const at = Date.now()
  return new Promise<T>((resolve, reject) => {
    const timer = setInterval(() => {
      const last = heard.get(id)?.()
      // A link that has gone fails the question itself.
      if (last === undefined) return
      const silent = Date.now() - Math.max(last, at)
      if (silent > (last > at ? FELL_SILENT_MS : NO_WORD_MS)) reject(new WentSilent())
    }, 250)
    // KAN-14567: a silent printer may never settle the read after its page goes away.
    const cancel = () => { clearInterval(timer); reject(new Error('Cancelled')) }
    signal?.addEventListener('abort', cancel, { once: true })
    Promise.resolve(asked).then(resolve, reject).finally(() => {
      signal?.removeEventListener('abort', cancel)
      clearInterval(timer)
    })
  })
}

export interface OpenWhole {
  /** One go, from the radio to the page. */
  open: () => Promise<void>;
  /** Hangs up what the last go left behind, so that the next one begins with the radio. */
  startOver: () => Promise<void>;
  /** The person went elsewhere, or the time is over. */
  over: () => boolean;
}

/** Opens it, and starts again from the radio for as long as that is of use. */
export async function openUntilShown (o: OpenWhole): Promise<void> {
  const started = Date.now()
  bluetoothProgress.before = 0
  try {
    for (let round = 1; ; round++) {
      try {
        return await o.open()
      } catch (error) {
        // Superseded: another printer was opened, or something started on the one that is open. Then this one is not wanted.
        const answer = isSettled(error) || (error as Error)?.name === 'SwitchSuperseded' || requestRefused(error) || !!pairableRefusal(error) || (error as Error)?.message === 'Cancelled'
        if (answer || round >= ROUNDS || o.over() || Date.now() - started > START_OVER_WITHIN_MS) throw error
        bluetoothStep(`opening, round ${round}`, `FAILED ${errorWords(error)}; again from the radio`)
        bluetoothProgress.before += 1
        await o.startOver()
        await new Promise(resolve => setTimeout(resolve, ROUND_PAUSE_MS))
        if (o.over()) throw error
      }
    }
  } finally {
    bluetoothProgress.before = 0
  }
}

/** Errors that say something to a person, by their kind. The client's own ("lost", "closed") do not. */
const SPEAKING = ['refused', 'bluetooth', 'bluetooth-hung-up', 'bluetooth-not-ready']

/** What the person is told of an open that failed: the words that say something, or plain ones for the rest. */
export function openingFailed (error: unknown, name: string): string | null {
  const e = error as { name?: string, kind?: unknown, status?: unknown } | null
  if (isSettled(error) || SPEAKING.includes(String(e?.kind)) || e?.status !== undefined || e?.name === 'RemoteOpenTimeout') return null
  return `${name} stopped answering over Bluetooth while it was opening. Keep this device near it, then try again.`
}
