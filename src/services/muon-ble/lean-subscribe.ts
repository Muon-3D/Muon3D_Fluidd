/**
 * What the page subscribes to while Bluetooth carries the printer (KAN-9668).
 *
 * Bluetooth carries a few KB/s. Subscribing to every Klipper object, as Fluidd
 * does, makes Moonraker's first answer about 330 KB (configfile alone is
 * ~290 KB: the raw config and the parsed settings) and its stream ~5 KB/s
 * after that. Moonraker pings the socket every 10 s and closes it when no pong
 * comes back within 20 s; its ping is queued behind whatever it has not sent
 * yet. So over Bluetooth every socket was closed 20 s after it opened, while
 * the first answer was still on its way, and the page reconnected and asked
 * for it all again: the "drops every 30 s" Jack saw on Newt (10 Dec).
 *
 * Over Bluetooth, then:
 *   - the large, rarely-changing fields (configfile's config and settings, the
 *     G-code command list) are fetched once over HTTP, a stream of their own,
 *     so they never sit in front of the socket's ping; the temperature history
 *     is not fetched (the charts fill live);
 *   - objects only diagnostics read (system_stats, the TMC monitor) are left
 *     out;
 *   - fields that change on every update but that the page never shows over
 *     Bluetooth (the toolhead's print clock, the MCUs' last_stats, a heater's
 *     control_stats, the Z column's live current) are left out of their
 *     objects.
 * Measured on Newt: the stream falls from ~5.3 to ~2.7 KB/s, and the socket's
 * first answer from ~330 KB to a few KB.
 */

import Vue from 'vue'

/**
 * Over Bluetooth, configfile's settings come after the subscription, over HTTP. Until they have,
 * the settings in the store are the defaults, not this printer's: the no-go regions Control
 * guards the head with are unknown, so it allows only raising the head (src/mixins/control.ts).
 * Stays pending if the fetch never lands: unknown is the safe answer.
 */
export const bluetoothSettings = Vue.observable({ pending: false })

/**
 * Whether what the printer has is still on its way, so that a part that has not come is not yet one it lacks. The tiles
 * said "Not available on this printer" of the print modes and lights of a printer that has both (KAN-13768).
 */
export function stillLoading (state: { socket?: { acceptingNotifications?: boolean } }): boolean {
  return bluetoothSettings.pending || state.socket?.acceptingNotifications === false
}

/** Objects left out whole: only diagnostics pages read them. */
export const BLUETOOTH_SKIPPED = new Set(['system_stats', 'tmc_driver_monitor'])

/**
 * Objects subscribed with only these fields; the rest are fetched once over
 * HTTP (`HEAVY_FIELDS_QUERY`).
 */
export const BLUETOOTH_ONLY: Record<string, string[]> = {
  configfile: ['save_config_pending', 'save_config_pending_items', 'warnings']
}

/** Objects not subscribed at all: what they hold is fetched once over HTTP (`HEAVY_FIELDS_QUERY`). */
export const BLUETOOTH_FETCHED_ONCE = new Set(['gcode'])

/** The heavy fields BLUETOOTH_ONLY holds back, in Moonraker's query form. */
export const HEAVY_FIELDS_QUERY = '/printer/objects/query?configfile=config,settings'
/**
 * The commands the printer knows, asked for by themselves and first: about 20 kB of the 346 kB. In one with the settings
 * they came 38 s after the printer was chosen, and until then the page said that it has no print modes (KAN-13768).
 */
export const COMMANDS_QUERY = '/printer/objects/query?gcode=commands'

/** Fields of an object left out over Bluetooth because they change every update. */
export function churningFields (name: string): string[] {
  if (name === 'toolhead') return ['estimated_print_time', 'print_time', 'stalls']
  if (name === 'z_power') return ['current', 'power', 'present_ratio', 'last_pgood_glitch_age']
  if (name === 'mcu' || name.startsWith('mcu ')) return ['last_stats']
  if (isHeater(name)) return ['control_stats']
  return []
}

function isHeater (name: string) {
  return name === 'heater_bed' ||
    name === 'extruder' || /^extruder\d+$/.test(name) ||
    name.startsWith('heater_generic ') ||
    name.startsWith('muon_hotend ')
}

/** The objects whose field names must be known before the subscription can leave some out. */
export function objectsToShape (objects: string[]): string[] {
  return objects.filter(name => !BLUETOOTH_SKIPPED.has(name) && !BLUETOOTH_FETCHED_ONCE.has(name) && !(name in BLUETOOTH_ONLY) && churningFields(name).length > 0)
}

/**
 * The subscription for Bluetooth: every object Fluidd would subscribe to, less
 * the skipped ones, with field lists where fields are left out. `fields` holds
 * each shaped object's field names (from a query); an object missing from it is
 * subscribed whole, so nothing is lost when a query falls short.
 */
export function leanSubscription (objects: string[], fields: Record<string, string[] | undefined>): Record<string, string[] | null> {
  const subscription: Record<string, string[] | null> = {}
  for (const name of objects) {
    if (BLUETOOTH_SKIPPED.has(name) || BLUETOOTH_FETCHED_ONCE.has(name)) continue
    if (name in BLUETOOTH_ONLY) {
      subscription[name] = BLUETOOTH_ONLY[name]
      continue
    }
    const drop = churningFields(name)
    const known = fields[name]
    subscription[name] = drop.length > 0 && known ? known.filter(field => !drop.includes(field)) : null
  }
  return subscription
}

/** A query for the shaped objects' fields, in Moonraker's query form, or null when there are none. */
export function shapeQuery (objects: string[]): string | null {
  const names = objectsToShape(objects)
  if (names.length === 0) return null
  return `/printer/objects/query?${names.map(encodeURIComponent).join('&')}`
}

/** What the Bluetooth subscription needs from the page; passed in so it can be tested without a printer. */
export interface LeanSubscribeDeps {
  /** A Moonraker `/printer/objects/query` over HTTP: its `result.status`. */
  query (path: string): Promise<Record<string, Record<string, unknown>>>;
  subscribe (objects: Record<string, string[] | null>): void;
}

/**
 * Subscribes for Bluetooth: asks over HTTP for the shaped objects' field names
 * (a few KB), then subscribes without what is left out. A failed ask still
 * subscribes, with those objects whole.
 */
export async function subscribeLean (objects: string[], deps: LeanSubscribeDeps): Promise<void> {
  const fields: Record<string, string[]> = {}
  const query = shapeQuery(objects)
  if (query) {
    try {
      const status = await deps.query(query)
      for (const [name, value] of Object.entries(status ?? {})) {
        if (value && typeof value === 'object') fields[name] = Object.keys(value)
      }
    } catch { /* subscribed whole below */ }
  }
  deps.subscribe(leanSubscription(objects, fields))
}

/** Tries for the held-back heavy fields, a few times: the page needs configfile's settings. */
export async function fetchHeavyFields (deps: Pick<LeanSubscribeDeps, 'query'>, tries = 3, waitMs = 2000, path = HEAVY_FIELDS_QUERY): Promise<Record<string, Record<string, unknown>> | null> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      return await deps.query(path)
    } catch {
      if (attempt < tries) await new Promise(resolve => setTimeout(resolve, waitMs * attempt))
    }
  }
  return null
}
