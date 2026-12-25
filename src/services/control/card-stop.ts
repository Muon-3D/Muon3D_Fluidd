/**
 * The emergency stop of one printer on the printers page (KAN-12733): which printer a press of "Emergency stop" in
 * that printer's menu is for (KAN-12956).
 *
 * It only names the target; `sendStop` does the rest, over every way there is. No role, route or setting is looked
 * at: the printer decides (KAN-12440).
 */
import Vue from 'vue'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { idText } from '@/services/muon-cloud/ids'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { plainUrl, provesItself } from '@/services/muon-cloud/ways-in'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { markStopped, openPrinter, sendStop, stopMarks, stopName, type StopTarget } from './emergency-stop'

type Store = Parameters<typeof openPrinter>[0]

/** The second click of a double click on a menu's button comes this soon, and this near, after the first. */
export const DOUBLE_CLICK_MS = 500
export const DOUBLE_CLICK_PX = 10
/** How far a menu of the top bar opens to the left of its button: the button's 44px and a gap. */
export const BESIDE_DOTS_PX = 52

/** The press that opened a menu. Null when a key opened it. */
export type OpeningPress = { at: number, x: number, y: number } | null

export function openingPress (event: MouseEvent): OpeningPress {
  return event.detail ? { at: Date.now(), x: event.clientX, y: event.clientY } : null
}

/**
 * Whether a press on a menu's entry is the second click of the double click that opened it (KAN-12956): soon after,
 * and where the first one was. Every other press is taken at once, and a key's always is (its click has detail 0).
 */
export function secondClick (event: MouseEvent, opened: OpeningPress): boolean {
  return !!event.detail && !!opened && Date.now() - opened.at < DOUBLE_CLICK_MS &&
    Math.hypot(event.clientX - opened.x, event.clientY - opened.y) <= DOUBLE_CLICK_PX
}

/**
 * The click a menu drops as the second half of the opening double click. Never one on the stop (KAN-13215): a real press
 * there always counts, and the menus keep the stop from under the press that opened them instead.
 */
export function swallowedClick (event: MouseEvent, opened: OpeningPress): boolean {
  return !(event.target as Element | null)?.closest?.('[data-action="estop"]') && secondClick(event, opened)
}

/** A menu's row as it reads now. Empty off a row. */
export function rowMeaning (target: EventTarget | null): string {
  const row = (target as Element | null)?.closest?.('[data-action]')
  return row ? `${row.getAttribute('data-action')}|${row.textContent?.replace(/\s+/g, ' ').trim()}` : ''
}

/**
 * A click on a row that no longer reads as it did when the finger went down presses nothing (KAN-13215). Never for the
 * stop, and never for a key.
 */
export function changedRow (event: MouseEvent, pressed: string): boolean {
  const now = rowMeaning(event.target)
  return !!event.detail && !!pressed && !now.startsWith('estop|') && now !== pressed
}

/** Whether a press at `opened` lands on `box`, or as near as a double click reaches. */
export function underPress (box: { left: number, right: number, top: number, bottom: number }, opened: OpeningPress): boolean {
  return !!opened && opened.x >= box.left - DOUBLE_CLICK_PX && opened.x <= box.right + DOUBLE_CLICK_PX &&
    opened.y >= box.top - DOUBLE_CLICK_PX && opened.y <= box.bottom + DOUBLE_CLICK_PX
}

/** The press stays with the button it began on, though the page moves under it before it ends (KAN-12733). */
export function holdPointer (event: PointerEvent) {
  try {
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  } catch { /* a pointer already gone: the click still works */ }
}

function addressOf (e: DirectoryEntry): string {
  // Where it was saved, and not another way to the printer it is only taken for.
  if (e.unsure) return e.saved.map(s => s.apiUrl).find(url => !!url) ?? ''
  const secure = secureNameOf(e.cloud) ?? secureNameOf({ secure_name: e.beside?.secureName })
  // The https page can only reach a printer's secure name.
  if (secure && window.location.protocol === 'https:') return `https://${secure}`
  const host = e.lan?.host ?? e.host
  if (host) return host.includes('://') ? host : plainUrl(host)
  return e.saved.map(s => s.apiUrl).find(url => !!url && !isManagedApiUrl(url)) ?? ''
}

/** A locked printer's address, from what only the stop may read (KAN-12749). Nothing shown reads this. */
function lockedAddressOf (e: DirectoryEntry): string {
  const at = e.beside?.stopAt
  const secure = secureNameOf({ secure_name: at?.secureName })
  if (secure && window.location.protocol === 'https:') return `https://${secure}`
  const host = e.stopOnly ?? at?.localAddrs[0]
  if (host) return host.includes('://') ? host : plainUrl(host)
  return secure ? `https://${secure}` : ''
}

/** Its key, as far as a card shows it. */
function idOf (e: DirectoryEntry): string | null {
  return e.endpointId ?? e.cloud?.id ?? e.beside?.printerId ?? e.lan?.endpointId ?? e.nearby?.endpointId ?? null
}

/** Without an id a name may be any printer's: the notice says which address the stop went to. */
function withAddress (target: StopTarget): StopTarget {
  if (target.id || !target.apiUrl) return target
  return { ...target, name: `${target.name} (${target.apiUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')})` }
}

type KeptFor = Pick<StopTarget, 'alsoBy' | 'alsoGuess' | 'alsoOwn' | 'entry'>

/** The printer Control has open, for this card: with what is kept for this card's own entry, not for another one saved at that address. */
function ownOnly (open: StopTarget, e: DirectoryEntry, own: KeptFor): StopTarget {
  if (!open.entry || e.saved.some(s => s === open.entry)) return open
  const target = { ...open }
  for (const kept of ['learned', 'entry', 'alsoBy', 'alsoGuess', 'alsoOwn'] as const) delete target[kept]
  return target.id ? target : { ...target, ...own }
}

export function cardStopTarget (e: DirectoryEntry, name: string, store: Store): StopTarget {
  const whose = idOf(e)
  // A locked printer's address is another way to the printer an unsettled entry is only taken for.
  const apiUrl = addressOf(e) || (e.unsure ? '' : lockedAddressOf(e))
  const id = e.unsure ? null : whose
  // `alsoBy`: the printer at the entry's address, now or when last met there, while the person has yet to say whether it is
  // that one (KAN-13412). The address gets the stop all the same, at once.
  const alsoBy = id ? null : whose ?? e.stopId
  const entry = id ? undefined : e.saved.find(s => !s.endpointId && s.apiUrl === apiUrl) ?? e.saved.find(s => !s.endpointId)
  const own: KeptFor = { ...(alsoBy ? { alsoBy } : {}), ...(alsoBy && e.stopGuess ? { alsoGuess: true as const } : {}), ...(alsoBy && e.stopOwn ? { alsoOwn: true as const } : {}), ...(entry ? { entry } : {}) }
  // The printer Control is connected to keeps its open socket, the quickest way there is. By id, or without one by
  // the very address that is open: never by name.
  const open = openPrinter(store)
  // Only one with an address: a printer kept for the stop after its open broke off has none, and the card may.
  if (open?.apiUrl && (whose && open.id ? idText(open.id) === idText(whose) : !whose && e.active === 'local' && open.apiUrl === apiUrl)) return withAddress(ownOnly(open, e, own))
  // `moved`: a printer at a plain address must say it is this one before the stop goes there (KAN-9809). A secure
  // name, or the address that served this page, is its own proof.
  return withAddress({ id, apiUrl, name: stopName(name), store: null, ...namesFor(e, id, apiUrl, store), ...(id && apiUrl && !provesItself(apiUrl) ? { moved: true } : {}), ...own, ...(!id && e.notSame?.length ? { notSame: e.notSame } : {}) })
}

/**
 * For a card of a printer with no id: the saved printers as the header's stop reads them, for the names rule, where one
 * of them could be another printer at this address. Where none is saved at the address itself, the card's own entry
 * stands for it there. A list that cannot be read is left out: the stop then keeps sending.
 */
function namesFor (e: DirectoryEntry, id: string | null, apiUrl: string, store: Store): Pick<StopTarget, 'saved'> {
  type Saved = { apiUrl?: string, endpointId?: string | null } | null
  const read = (): Saved[] => {
    const list = (store.state.config as { instances?: Saved[] } | undefined)?.instances ?? []
    const own = e.saved?.[0]
    return own && !list.some(i => i?.apiUrl === apiUrl) ? [{ ...own, apiUrl }, ...list] : list
  }
  try {
    return !id && read().some(i => !!i?.endpointId) ? { saved: read } : {}
  } catch {
    return {}
  }
}

const presses: Record<string, number> = {}

export function cardStopKey (e: DirectoryEntry): string {
  return idText(idOf(e) ?? e.key)
}

/** The card is gone (removed, unlinked, left): so is what it said of a stop, which nobody could see or close any more. */
export function forgetCardStop (e: DirectoryEntry): void {
  const key = cardStopKey(e)
  presses[key] = (presses[key] ?? 0) + 1
  Vue.delete(stopMarks.failed, key)
  Vue.delete(stopMarks.stopped, key)
}

/** A press in a card's menu. The notice follows only the last press, so each card keeps its own outcome (`stopMarks`). */
export async function pressCardStop (e: DirectoryEntry, name: string, store: Store): Promise<void> {
  const key = cardStopKey(e)
  const press = presses[key] = (presses[key] ?? 0) + 1
  Vue.delete(stopMarks.failed, key)
  Vue.delete(stopMarks.stopped, key)
  const target = cardStopTarget(e, name, store)
  const outcome = await sendStop(target)
  if (presses[key] !== press) return
  if (outcome === 'failed') Vue.set(stopMarks.failed, key, target)
  else markStopped(key, target)
}
