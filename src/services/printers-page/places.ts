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

function rest () {
  clearTimeout(resting)
  resting = setTimeout(() => {
    resting = undefined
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
 * Whether `b` would be drawn where `a` is, in the same kind of card: else it waits with what it says, too. Its state is
 * read on: a menu opened before the printer has said that it is printing gets its Pause and Stop print. Only a page that
 * shows printers by their state (`byState`) would take it out of the list.
 */
const sameKind = (a: PrinterTile, b: PrinterTile, byState: boolean) => (!byState || a.state === b.state) &&
  (a.entry.beside?.access === 'locked') === (b.entry.beside?.access === 'locked') && a.entry.row?.action === b.entry.row?.action

/** The page as `shown`, each printer in its place there, with what `now` says of it. */
export function keepPlaces (shown: PrintersPage, now: PrintersPage, byState = false): PrintersPage {
  const everywhere = [...now.printingNow, ...now.groups.flatMap(g => g.tiles), ...now.found, ...now.offline, ...now.other]
  const keep = (tiles: PrinterTile[], first: PrinterTile[]) => tiles.map(tile => {
    const is = (t: PrinterTile) => samePrinter(tile, t)
    // Two entries can be one printer: each goes on as itself.
    const by = first.find(t => t.entry.key === tile.entry.key && is(t)) ?? first.find(is) ?? everywhere.find(is)
    return by && sameKind(tile, by, byState) ? { ...by, key: tile.key } : tile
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
  return fresh.length ? { ...shown, late: [...shown.late ?? [], ...fresh] } : shown
}

/** For one page: the order to draw. Called again whenever what it is made of changes, and when a held order may go. */
export class Places {
  private shown: PrintersPage | null = null

  of (now: PrintersPage, byState = false): PrintersPage {
    // Read, so that the end of a hold asks again.
    const turn = waited.turn
    if (turn >= 0 && held() && this.shown) {
      waiting = true
      // Never under a finger that is down, or was a moment ago.
      if (!pressed && resting === undefined) this.shown = addFound(this.shown, now)
      return keepPlaces(this.shown, now, byState)
    }
    this.shown = now
    return now
  }
}
