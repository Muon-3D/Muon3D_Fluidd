/**
 * Setting up a radio connection that may not last (KAN-13413).
 *
 * On some computers a new connection to a printer is lost 240 ms after it came up, now and then several times in a row
 * (measured on Windows with a Realtek adapter, 24 Dec 2026). What follows there is the browser's and Windows' doing:
 *
 * - Windows brings the lost link back by itself about 210 ms later. A connect() asked for after that is answered at once,
 *   with that link, and the browser never looks up what is on it: nothing it is asked is ever answered. One asked for before
 *   that is a connection like any other. So a lost one is made again at once.
 * - After the page has hung up, Windows keeps the link for about 3 s. A connect() meanwhile is answered at once too, and
 *   that connection ends when the 3 s are over. So the page waits them out.
 *
 * On every try everything is looked up afresh, and nothing late of an earlier one counts.
 */
import type { ConnectTiming } from './timing'
import { bluetoothProgress } from './progress'
import { bluetoothStep, bluetoothTimed, errorWords } from './trace'
import type { BleDevice, GattServer } from './web-bluetooth-types'

/** How long a new connection's answers may take, by try: it is 1.2 s where all is well, and a slow computer gets longer. */
export const GATT_QUIET_MS = [4_000, 5_000, 6_000, 8_000]
/**
 * A connection answered at once (0 ms, measured) after one was lost is no new one, and has this long to show that it is any
 * good. A new one takes 50 ms and more to come up, and its answers up to 1.3 s: that one is never held to this.
 */
const AT_ONCE_MS = 10
export const LEFTOVER_QUIET_MS = 2_000
/** How long the computer may keep a link after the page has hung it up. */
export const LET_GO_MS = { windows: 3_400, other: 1_000 }
/**
 * After a drop: at once, every time. A pause looks kinder and is what fails: with 300 ms the person sat through 6 s of
 * silence on the link Windows had brought back, was asked to wait again, and stood at the list (KAN-13413, 24 Dec 2026).
 */
const AFTER_DROP_MS = 30
/** After a connection that did not come up at all. */
const NOT_UP_MS = [300, 800, 1_500, 3_000]
/** The longest one connection may take to come up. Far from the printer that can be long; a further try would not help. */
export const GATT_CONNECT_MS = 20_000
/** A lost connection costs a third of a second, so there may be many: where six in ten are lost, 16 in a row are not. */
export const GATT_TRIES = 16
/** One that does not come up at all: out of reach, or the radio is off. */
const NOT_UP_TRIES = 4
/** No further try is begun later than this. */
export const GATT_GIVE_UP_MS = 30_000

/** When this page last hung up on each device: Windows keeps the link for a while after that. */
const hungUpAt = new WeakMap<object, number>()
export const noteHungUp = (device: object): void => { hungUpAt.set(device, Date.now()) }

const at = (list: ReadonlyArray<number>, n: number) => list[Math.min(n, list.length - 1)]
const letGoMs = () => /Windows/.test(typeof navigator === 'undefined' ? '' : navigator.userAgent) ? LET_GO_MS.windows : LET_GO_MS.other

/** The connection ended while it was being set up. */
export class GattDropped extends Error {
  constructor () { super('The printer went away while connecting.') }
}

/** The connection is up, and what was asked over it is not answered. */
export class GattQuiet extends Error {
  constructor () { super('The Bluetooth connection timed out: it is up, but nothing comes back over it.') }
}

/** The connection never came up, however long it was waited for. */
class GattNotUp extends Error {
  constructor () { super('Bluetooth timed out while connecting to the printer.') }
}

/** Every connection went down or stayed silent: the last one's error is `last`. */
export class GattGaveUp extends Error {
  readonly last: unknown
  constructor (last: unknown) {
    super((last as Error)?.message ?? String(last))
    this.name = 'GattGaveUp'
    this.last = last
  }
}

/** True when a GATT step failed because the connection went down under it. */
function gattWentDown (error: unknown, gatt: { connected?: boolean }): boolean {
  if (error instanceof GattDropped || error instanceof GattQuiet) return true
  if (gatt.connected === false) return true
  const e = error as { name?: string, message?: string } | null
  return e?.name === 'NetworkError' || /disconnected|\(re\)connect|retrieve services/i.test(e?.message ?? '')
}

/** One step on a connection: ends as soon as the connection does. `what` names it in the trace. */
export type GattStep = <S>(what: string, asked: Promise<S>) => Promise<S>

export interface GattSetup<T> {
  device: BleDevice;
  /** What the printer is called, for the page to say so while it goes on. */
  name?: string | null;
  /** On a connection that has just come up. Nothing looked up on an earlier one may be used. */
  use: (server: GattServer, step: GattStep) => Promise<T>;
  timing?: ConnectTiming;
  /** What a try that failed left behind. */
  undo?: () => void;
  /** The whole open was given up. */
  stopped?: () => boolean;
}

interface Try { n: number, /** A connection was lost or hung up before this one. */ again: boolean, /** This one came up. */ up: boolean }

/** Runs `use` on a connection to the device, on a new one each time it goes down or quiet, until that is no use (`GattGaveUp`). */
export async function overGatt<T> (o: GattSetup<T>): Promise<T> {
  const gatt = o.device.gatt
  if (!gatt) throw new Error('The printer offered no GATT connection.')
  // A link this page has just hung up is not to be met again: on Windows it answers at once and ends within seconds.
  const kept = letGoMs() === LET_GO_MS.windows ? LET_GO_MS.windows - (Date.now() - (hungUpAt.get(o.device) ?? 0)) : 0
  if (kept > 0) await new Promise(resolve => setTimeout(resolve, kept))
  const started = Date.now()
  /** Silent ones: only they make the next one's time longer. */
  let quiet = 0
  let notUp = 0
  try {
    for (let n = 0; ; n++) {
      Object.assign(bluetoothProgress, { name: o.name ?? null, attempt: n + 1 })
      const mine: Try = { n: quiet, again: n > 0, up: false }
      try {
        return await oneTry(o, gatt, mine)
      } catch (error) {
        o.undo?.()
        // What stops a connection from coming up has many names, and right after the browser's Pair step it passes (KAN-1396).
        const lost = !mine.up || gattWentDown(error, gatt)
        if (error instanceof GattNotUp || gatt.connected !== false) {
          try { gatt.disconnect() } catch { /* already gone */ }
        }
        if (error instanceof GattNotUp || !lost || o.stopped?.()) throw error
        const pause = !mine.up ? at(NOT_UP_MS, notUp++) : error instanceof GattQuiet ? letGoMs() : AFTER_DROP_MS
        if (error instanceof GattQuiet) quiet++
        if (n + 1 >= GATT_TRIES || notUp >= NOT_UP_TRIES || Date.now() - started + pause > GATT_GIVE_UP_MS) throw new GattGaveUp(error)
        bluetoothStep(`radio connection, try ${n + 1}`, `FAILED ${errorWords(error)}; again in ${pause} ms`)
        await new Promise(resolve => setTimeout(resolve, pause))
        if (o.stopped?.()) throw error
      }
    }
  } finally {
    bluetoothProgress.attempt = 0
  }
}

async function oneTry<T> (o: GattSetup<T>, gatt: GattServer, mine: Try): Promise<T> {
  let end: (error: Error) => void = () => {}
  const ended = new Promise<never>((_resolve, reject) => { end = reject })
  ended.catch(() => {})
  const onDrop = () => end(new GattDropped())
  o.device.addEventListener('gattserverdisconnected', onDrop)
  const step: GattStep = async (what, asked) => {
    const answer = await bluetoothTimed(what, Promise.race([asked, ended]))
    if (gatt.connected === false || o.stopped?.()) throw new GattDropped()
    return answer
  }
  let timer = setTimeout(() => end(new GattNotUp()), GATT_CONNECT_MS)
  let phase: 'gatt' | 'discovery' = 'gatt'
  try {
    o.timing?.begin()
    const asked = Date.now()
    const server = await step('radio connection', gatt.connect())
    o.timing?.end('gatt')
    phase = 'discovery'
    mine.up = true
    const leftover = mine.again && Date.now() - asked < AT_ONCE_MS
    clearTimeout(timer)
    timer = setTimeout(() => end(new GattQuiet()), leftover ? LEFTOVER_QUIET_MS : at(GATT_QUIET_MS, mine.n))
    return await o.use(server, step)
  } finally {
    clearTimeout(timer)
    o.timing?.end(phase)
    o.device.removeEventListener('gattserverdisconnected', onDrop)
  }
}
