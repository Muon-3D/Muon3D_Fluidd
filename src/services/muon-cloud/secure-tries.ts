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
  /** KAN-14835: a failed probe only describes this name, on this network. */
  probed?: string;
  completed?: number;
  /** The way without the name: being tried, up, failed, or not in this page's own client. */
  lan?: 'asking' | 'up' | 'failed' | 'missing';
  /** Whether it says who it is at any address it is known by here. Only read, never opened (KAN-13413). */
  here?: 'asking' | 'yes' | 'no';
  hereAt?: number;
  lanAt?: number;
}

const tries = Vue.observable({ by: {} as Record<string, Tries> })
/** The secure name's question still open, by printer, and since when. */
const probes = new Map<string, { at: number, probe: Promise<SecureReach> }>()

/** An id from damaged saved data is not always text: it must not throw, as connection-proof's `idText`. */
const keyOf = (id: string) => String(id).toLowerCase()

function note (id: string, change: Tries) {
  Vue.set(tries.by, keyOf(id), { ...tries.by[keyOf(id)], ...change })
}

export const noteHere = (id: string, here: NonNullable<Tries['here']>) => note(id, { here, hereAt: here === 'yes' ? Date.now() : undefined })
/** A way without the name that was still being tried when the network changed: what it comes to says nothing now. */
const lanBefore = new Set<string>()
export function noteLanTry (id: string, lan: NonNullable<Tries['lan']>) {
  const key = keyOf(id)
  if (lan === 'asking') lanBefore.delete(key)
  else if (lanBefore.delete(key)) return
  note(id, { lan, lanAt: lan === 'up' ? Date.now() : undefined })
}

/** Something says this printer may be reached again (KAN-14730): what failed before is in doubt until it is tried again. */
export function forgetFailed (id: string) {
  const { name, lan } = triesOf(id)
  if (name === 'unreachable') note(id, { name: undefined })
  if (lan === 'failed') note(id, { lan: undefined })
}

export function noteNameTry (id: string, probe: Promise<SecureReach>, probed?: string) {
  const key = keyOf(id)
  const mine = { at: Date.now(), probe }
  probes.set(key, mine)
  note(id, { name: 'asking', probed, completed: undefined })
  const done = (name: SecureReach) => {
    if (probes.get(key) !== mine) return
    probes.delete(key)
    note(id, { name, completed: Date.now() })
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
  const open = probes.get(keyOf(id))
  if (!open) return false
  return await within(open.probe, Math.max(0, open.at + PAGE_AFTER_MS - Date.now())) === 'reached'
}

export const triesOf = (id: string): Tries => tries.by[keyOf(id)] ?? {}

// On another network nothing heard before says anything any more (KAN-14730).
if (typeof window !== 'undefined') {
  const forgetNetwork = () => {
    for (const id of Object.keys(tries.by)) {
      if (tries.by[id].lan === 'asking') lanBefore.add(id)
      note(id, { here: undefined, name: undefined, lan: undefined })
    }
    // A question still open was asked on the other network: its answer is not written (`done`).
    probes.clear()
  }
  window.addEventListener('offline', forgetNetwork)
  window.addEventListener('online', forgetNetwork)
}

/** For tests. */
export function forgetTries () {
  tries.by = {}
  probes.clear()
  lanBefore.clear()
}
