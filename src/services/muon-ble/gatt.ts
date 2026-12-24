/**
 * Setting up a radio connection that may not last (KAN-13413).
 *
 * On some computers the first connection to a printer goes down within a second of coming up and is back a moment later
 * (measured on Windows with a Realtek adapter, 24 Dec 2026: up, down after 240 ms, up again after 210 ms). To the page the
 * first one is then gone, with all that was looked up on it, and what it had asked may never be answered: there is no
 * error to see, only silence. So a connection that ends, or that goes quiet, while it is being set up is not the end: the
 * same device is connected again, everything is looked up afresh, and nothing late of an earlier try counts.
 */
import type { ConnectTiming } from './timing'
import { bluetoothStep, bluetoothTimed, errorWords } from './trace'
import type { BleDevice, GattServer } from './webBluetooth'

/** How long the answers of one connection may take, by try. The first silence costs little; a slow computer has longer after it. */
export const GATT_QUIET_MS = [5_000, 6_000, 7_000, 8_000]
/** No further try is begun later than this. */
export const GATT_GIVE_UP_MS = 20_000
/**
 * The pauses after this page hung up a silent connection itself. The browser can hand out a connection that is still going
 * down, and Windows holds one for about 3.3 s after the page has let go of it (link.ts, GATT_RETRY_MS).
 */
const AFTER_SILENCE_MS = [750, 1_500, 3_000]

/** The connection ended while it was being set up. */
export class GattDropped extends Error {
  constructor () { super('The printer went away while connecting.') }
}

/** The connection is up, and what was asked over it is not answered. */
export class GattQuiet extends Error {
  constructor () { super('The Bluetooth connection timed out: it is up, but nothing comes back over it.') }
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
  /** On a connection that has just come up. Nothing looked up on an earlier one may be used. */
  use: (server: GattServer, step: GattStep) => Promise<T>;
  /** The pauses before the 2nd, 3rd and 4th try after a drop. */
  pausesMs: ReadonlyArray<number>;
  timing?: ConnectTiming;
  /** What a try that failed left behind. */
  undo?: () => void;
  /** The whole open was given up. */
  stopped?: () => boolean;
}

/** Runs `use` on a connection to the device, on a new one each time it goes down or quiet, until that is no use (`GattGaveUp`). */
export async function overGatt<T> (o: GattSetup<T>): Promise<T> {
  const gatt = o.device.gatt
  if (!gatt) throw new Error('The printer offered no GATT connection.')
  const started = Date.now()
  for (let n = 0; ; n++) {
    try {
      return await oneTry(o, gatt, GATT_QUIET_MS[Math.min(n, GATT_QUIET_MS.length - 1)])
    } catch (error) {
      o.undo?.()
      const lost = gattWentDown(error, gatt)
      if (gatt.connected !== false) {
        try { gatt.disconnect() } catch { /* already gone */ }
      }
      if (!lost || o.stopped?.()) throw error
      if (n >= o.pausesMs.length) throw new GattGaveUp(error)
      const pause = error instanceof GattQuiet ? Math.max(o.pausesMs[n], AFTER_SILENCE_MS[Math.min(n, AFTER_SILENCE_MS.length - 1)]) : o.pausesMs[n]
      if (Date.now() - started + pause > GATT_GIVE_UP_MS) throw new GattGaveUp(error)
      bluetoothStep(`radio connection, try ${n + 1}`, `FAILED ${errorWords(error)}; again in ${pause} ms`)
      await new Promise(resolve => setTimeout(resolve, pause))
      if (o.stopped?.()) throw error
    }
  }
}

async function oneTry<T> (o: GattSetup<T>, gatt: GattServer, quietMs: number): Promise<T> {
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
  let timer: ReturnType<typeof setTimeout> | undefined
  let phase: 'gatt' | 'discovery' = 'gatt'
  try {
    o.timing?.begin()
    // How long a connection takes to come up is the caller's to bound: far from the printer it can be long.
    const server = await step('radio connection', gatt.connect())
    o.timing?.end('gatt')
    phase = 'discovery'
    timer = setTimeout(() => end(new GattQuiet()), quietMs)
    return await o.use(server, step)
  } finally {
    clearTimeout(timer)
    o.timing?.end(phase)
    o.device.removeEventListener('gattserverdisconnected', onDrop)
  }
}
