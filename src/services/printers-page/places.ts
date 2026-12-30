/**
 * The printers page keeps every printer in its place while somebody is pressing something or has a menu open (KAN-13615).
 *
 * Printers move between the page's lists as they report in: found nearby, then in the account, then offline. Each list
 * draws its own cards and rows, so a printer that moves is drawn anew. A press on its three dots in that moment was lost, a
 * menu open on it closed, with Emergency stop in it, and another printer could come under the finger.
 *
 * So the order stands still from the moment a finger or a button goes down until REST_MS after the last one is up, and for
 * as long as a menu with the stop is open. What is said of a printer goes on being read, in the place it has. A printer
 * found while a menu is open is drawn after all the others, where it moves none of them (KAN-13648). Then the page takes
 * the order as it is by now, once.
 */
import Vue from 'vue'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrintersPage, PrinterTile } from './model'

/** After the last finger is up: its click, and a second tap, come within this. */
export const REST_MS = 450
/** A press whose end is never seen holds nothing longer than this. */
const PRESS_MS = 10_000

/** Read by whatever draws the page: goes up when an order that had to wait may be taken. */
const waited = Vue.observable({ turn: 0 })
let menus = 0
let pressed = false
let resting: ReturnType<typeof setTimeout> | undefined
let limit: ReturnType<typeof setTimeout> | undefined
/** A new order came while the old one was held. */
let waiting = false

const held = () => menus > 0 || pressed || resting !== undefined

/** What waits for nobody to be pressing, and no menu to be open. */
const afterwards: Array<() => void> = []
/** Resolves then: for what draws the printers anew, which would take an open menu with it. */
export const whenStill = () => new Promise<void>(resolve => { if (held()) afterwards.push(resolve); else resolve() })

function rest () {
  clearTimeout(resting)
  resting = setTimeout(() => {
    resting = undefined
    if (!held()) for (const go of afterwards.splice(0)) go()
    if (pressed || !waiting) return
    // With a menu still open the order stays as it is: only what was found meanwhile is added.
    waiting = menus > 0
    waited.turn++
  }, REST_MS)
}

/** The pointers that are down, by their number. */
const pointers = new Set<number>()

function down (event: Event) {
  if (event.type === 'pointerdown') pointers.add((event as PointerEvent).pointerId)
  pressed = true
  clearTimeout(limit)
  limit = setTimeout(up, PRESS_MS)
}

function up () {
  if (!pressed) return
  pressed = false
  pointers.clear()
  clearTimeout(limit)
  rest()
}

/** The last finger is up. Not heard where its press took the button away it began on: then its pointer says it. */
const lifted = (event: Event) => { if (!(event as TouchEvent).touches?.length) up() }
function pointerUp (event: Event) {
  const { pointerId, pointerType } = event as PointerEvent
  pointers.delete(pointerId)
  // A finger that begins to scroll is still down: the browser takes back only its pointer.
  if (!pointers.size && !(event.type === 'pointercancel' && pointerType === 'touch')) up()
}

let pages = 0

/** While a page of printers is on the screen, presses hold its order. Returns the end of it. */
export function watchPresses (): () => void {
  const on = (add: boolean) => {
    const set = add ? window.addEventListener : window.removeEventListener
    set('pointerdown', down, true)
    set('touchstart', down, { capture: true, passive: true })
    set('touchend', lifted, true)
    set('touchcancel', lifted, true)
    set('pointerup', pointerUp, true)
    set('pointercancel', pointerUp, true)
    set('blur', up)
  }
  if (!pages++) on(true)
  let over = false
  return () => {
    if (over) return
    over = true
    if (--pages) return
    on(false)
    up()
  }
}

/** An open menu holds the order. Returns the release. */
export function holdPlaces (): () => void {
  menus++
  let over = false
  return () => {
    if (over) return
    over = true
    menus--
    rest()
  }
}

const idOf = (e: DirectoryEntry) => (e.endpointId ?? e.cloud?.id ?? e.beside?.printerId ?? e.lan?.endpointId ?? e.nearby?.endpointId ?? '').toLowerCase()

/** The same printer beyond doubt: by its id, or, where one is not known, by the same key, or one name at one address. */
function samePrinter (a: PrinterTile, b: PrinterTile): boolean {
  const [one, other] = [idOf(a.entry), idOf(b.entry)]
  if (one && other) return one === other
  const at = (e: DirectoryEntry) => e.lan?.host ?? e.host ?? ''
  return a.name === b.name && (a.entry.key === b.entry.key || (!!at(a.entry) && at(a.entry) === at(b.entry)))
}

/**
 * Whether `b` would be drawn where `a` is, in the same kind of card. Only a page that shows printers by their state
 * (`byState`) would take one with another state out of the list.
 */
const sameKind = (a: PrinterTile, b: PrinterTile, byState: boolean) => (!byState || a.state === b.state) &&
  (a.entry.beside?.access === 'locked') === (b.entry.beside?.access === 'locked') && a.entry.row?.action === b.entry.row?.action

/** The printer as its place and its kind of card go by: what it was as its place was held, else as it is. */
export const placed = (tile: PrinterTile): PrinterTile => tile.as ?? tile

const withoutOlder = (entry: DirectoryEntry): DirectoryEntry => entry.older ? { ...entry, older: undefined, newKey: undefined } : entry

/**
 * The page as `shown`, each printer in its place there, with what `now` says of it: a menu opened before the account's
 * list has come loses its "Link printer" and gets its Unlink, and one opened before the print is known gets Pause and Stop
 * print, all where it is (KAN-13648). `pressed`: under a finger that is down a card never turns into another kind, or its
 * button would go with the press on it.
 */
export function keepPlaces (shown: PrintersPage, now: PrintersPage, byState = false, pressed = false): PrintersPage {
  const everywhere = [...now.printingNow, ...now.groups.flatMap(g => g.tiles), ...now.found, ...now.offline, ...now.other]
  // An older entry (new-key.ts) neither comes into a card nor leaves it meanwhile, though its printer may have answered. The
  // question goes at once.
  const withOlder = (entry: DirectoryEntry, was: DirectoryEntry): DirectoryEntry => {
    if (!was.older) return withoutOlder(entry)
    return entry.older ? entry : { ...entry, older: was.older.map(o => everywhere.find(t => !!idOf(o) && idOf(t.entry) === idOf(o))?.entry ?? o) }
  }
  const keep = (tiles: PrinterTile[], first: PrinterTile[]) => tiles.map(tile => {
    const is = (t: PrinterTile) => samePrinter(tile, t)
    // Two entries can be one printer: each goes on as itself.
    const by = first.find(t => t.entry.key === tile.entry.key && is(t)) ?? first.find(is) ?? everywhere.find(is)
    if (!by || (pressed && !sameKind(tile, by, byState))) return tile
    const was = placed(tile)
    // Expiry changes filter membership, even though the last reported state is unchanged.
    // Keep the place, but let the label and action gate update under a press.
    const sameFilter = !byState || !!was.stale === !!by.stale
    return { ...by, key: tile.key, entry: withOlder(by.entry, tile.entry), ...(sameFilter && sameKind(was, by, byState) ? {} : { as: was }) }
  })
  return {
    ...shown,
    printingNow: keep(shown.printingNow, now.printingNow),
    groups: shown.groups.map(g => ({ ...g, tiles: keep(g.tiles, now.groups.find(n => n.id === g.id)?.tiles ?? []) })),
    found: keep(shown.found, now.found),
    offline: keep(shown.offline, now.offline),
    other: keep(shown.other, now.other),
    ...(shown.late ? { late: keep(shown.late, now.found) } : {})
  }
}

const hostOf = ({ entry }: PrinterTile) => entry.lan?.host ?? entry.host

/** `shown` with the printers found since, at its end. One that may be a printer already there waits. */
export function addFound (shown: PrintersPage, now: PrintersPage): PrintersPage {
  const there = [...shown.printingNow, ...shown.groups.flatMap(g => g.tiles), ...shown.found, ...shown.offline, ...shown.other, ...shown.late ?? []]
  const fresh = now.found.filter(tile => !there.some(t => samePrinter(t, tile) || (!!hostOf(t) && hostOf(t) === hostOf(tile))))
  // Its older entry still has a place of its own, and is not drawn twice: the two come together with the new order (KAN-13412).
  return fresh.length ? { ...shown, late: [...shown.late ?? [], ...fresh.map(tile => ({ ...tile, entry: withoutOlder(tile.entry) }))] } : shown
}

/** For one page: the order to draw. Called again whenever what it is made of changes, and when a held order may go. */
export class Places {
  private shown: PrintersPage | null = null

  of (now: PrintersPage, byState = false): PrintersPage {
    // Read, so that the end of a hold asks again.
    const turn = waited.turn
    if (turn >= 0 && held() && this.shown) {
      waiting = true
      // Never under a finger that is down, or was a moment ago. What has been said since the hold began stays said.
      const underFinger = pressed || resting !== undefined
      if (underFinger) return keepPlaces(this.shown, now, byState, true)
      this.shown = keepPlaces(addFound(this.shown, now), now, byState)
      return this.shown
    }
    this.shown = now
    return now
  }
}
