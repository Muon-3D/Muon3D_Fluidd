/**
 * What the secure ways to a printer did when they were last tried (KAN-13413), for the words on its page and for the
 * wait before anything unencrypted. Kept by the ways themselves (connect-in-place.ts, wt-route.ts).
 */
import Vue from 'vue'
import { within, type SecureReach } from './secure-head-start'

/** What the secure ways of one printer did when they were last tried. */
interface Tries {
  /** Its secure name: still being asked, or what became of it. */
  name?: SecureReach | 'asking';
  /** The way without the name: being tried, up, failed, or not in this page's own client. */
  lan?: 'asking' | 'up' | 'failed' | 'missing';
  /** Whether it says who it is at any address it is known by here. Only read, never opened (KAN-13413). */
  here?: 'asking' | 'yes' | 'no';
}

const tries = Vue.observable({ by: {} as Record<string, Tries> })
/** The secure name's question still open, by printer, and since when. */
const probes = new Map<string, { at: number, probe: Promise<SecureReach> }>()

function note (id: string, change: Tries) {
  Vue.set(tries.by, id.toLowerCase(), { ...tries.by[id.toLowerCase()], ...change })
}

export const noteHere = (id: string, here: NonNullable<Tries['here']>) => note(id, { here })
export const noteLanTry = (id: string, lan: NonNullable<Tries['lan']>) => note(id, { lan })

export function noteNameTry (id: string, probe: Promise<SecureReach>) {
  const key = id.toLowerCase()
  const mine = { at: Date.now(), probe }
  probes.set(key, mine)
  note(id, { name: 'asking' })
  const done = (name: SecureReach) => {
    if (probes.get(key) !== mine) return
    probes.delete(key)
    note(id, { name })
  }
  probe.then(done, () => done('unreachable'))
}

/** How long the secure ways have to themselves before the page says what is going on. */
export const PAGE_AFTER_MS = 5000

/**
 * Before a printer is opened without encryption because the person chose that earlier: its secure name gets the rest of
 * its five seconds (KAN-13413). True when it answered.
 */
export async function nameAnswersFirst (id: string): Promise<boolean> {
  const open = probes.get(id.toLowerCase())
  if (!open) return false
  return await within(open.probe, Math.max(0, open.at + PAGE_AFTER_MS - Date.now())) === 'reached'
}

export const triesOf = (id: string): Tries => tries.by[id.toLowerCase()] ?? {}

// On another network its silence says nothing any more.
if (typeof window !== 'undefined') {
  const forgetHere = () => { for (const id of Object.keys(tries.by)) if (tries.by[id].here) note(id, { here: undefined }) }
  window.addEventListener('offline', forgetHere)
  window.addEventListener('online', forgetHere)
}

/** For tests. */
export function forgetTries () {
  tries.by = {}
  probes.clear()
}
