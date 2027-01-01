/**
 * The second press of a double one on a menu's three dots does nothing (KAN-13614). As the menu opens the page may
 * scroll, or narrow by its scrollbar, so the dots leave the place that was pressed and something else lies there: a
 * card's link, say, which would open that printer's page and take the menu, with Emergency stop in it, away.
 *
 * For DOUBLE_CLICK_MS after the menu was opened, while it is open, a click where the dots were presses nothing, whatever
 * is there by then. After that, for as long as LATER_MS, a press there is one on the dots again: with `close` given, it
 * closes the menu and does nothing else. Once the menu has closed, by an entry taken or by any other press, every click counts again.
 * So they do once its button is no longer on the page (KAN-14119): a page left by a link, the back button or a route takes
 * the menu with it without closing it, and the next three dots at that place were dropped for up to LATER_MS.
 * Never one on a stop, never one in a menu, which has a rule of its own (card-stop.ts), and never a key's.
 */
import { DOTS } from '@/components/layout/late'
import { isStop } from '@/directives/stop-press'
import { DOUBLE_CLICK_MS, DOUBLE_CLICK_PX, type OpeningPress } from './card-stop'

/**
 * The menu a stop was pressed in closes as the stop goes. A second press in a hurry then lands on what lay under it: it
 * opens nothing, for as long as after a menu's opening. A stop there, or a menu opened meanwhile, takes its press.
 *
 * Whoever has pressed somewhere else since, and comes back to this place, means the next printer: three dots there open their
 * menu then. Nothing else there takes a press meant for a closed menu, for the whole time: the press that sent the stop may
 * itself be let go beside its entry, and that counts as one somewhere else (KAN-14142).
 */
export function dropPressAt (place: Place) {
  dropPresses({ at: Date.now(), x: NaN, y: NaN }, place, () => true, undefined, true)
}

/** How long after a menu's opening the place where its dots were still stands for them. */
const LATER_MS = 2500

type Place = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

const inPlace = (event: MouseEvent | Touch, { left, right, top, bottom }: Place) =>
  event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom

const near = (event: MouseEvent, { x, y }: { x: number, y: number }) => Math.hypot(event.clientX - x, event.clientY - y) <= DOUBLE_CLICK_PX

/** `opened` is the press that opens the menu, `button` the menu's dots, at this moment still where they were pressed. */
export function dropSecondPress (opened: OpeningPress, button: Element, isOpen: () => boolean, close?: () => void) {
  // A key opened it: there is no second press.
  if (!opened) return
  // Read off the button itself, so no user of this has to remember to end it when its component goes.
  dropPresses(opened, button.getBoundingClientRect(), () => button.isConnected && isOpen(), close)
}

/** Ends by itself. `dotsLater`: three dots there take their press once one was made somewhere else. */
function dropPresses (opened: NonNullable<OpeningPress>, dots: Place, stands: () => boolean, close?: () => void, dotsLater = false) {
  const until = opened.at + DOUBLE_CLICK_MS
  let elsewhere = false
  const end = () => {
    clearTimeout(timer)
    window.removeEventListener('click', heard, true)
  }
  const heard = (event: MouseEvent) => {
    // Its menu has closed, or is gone with its page: opened again, that opening has a rule of its own.
    if (!stands()) return end()
    const target = event.target as Element | null
    const late = Date.now() >= until
    if (!event.detail || (late && !close)) return
    if (!(inPlace(event, dots) || near(event, opened))) {
      elsewhere = true
      return
    }
    if (isStop(target) || target?.closest?.('[role="menu"]') || (dotsLater && elsewhere && target?.closest?.(DOTS))) return
    event.stopImmediatePropagation()
    event.preventDefault()
    if (!late) return
    end()
    close?.()
    // That one may be the first of a double press, too.
    dropPressAt(dots)
  }
  // Captured on the window: before the page's links, and before what closes a menu at a click beside it.
  window.addEventListener('click', heard, true)
  const timer = setTimeout(end, close ? LATER_MS : DOUBLE_CLICK_MS)
}

/** A row may move into the space just vacated by a number's buttons. */
export function dropNumberPress (place: Place) {
  const exceptions = [
    '.app-header__stop', '.header-stop', '.stop-notice', '[data-stop-row]', '[data-tid$="-stop"]', '[data-tid$="estop"]',
    '[data-tid="command-cancel"]', '[data-tid$="cool-down"]', '[data-tid="quick-cool"]', '[data-tid="m1-heat-off"]',
    '[data-tid="heater-off"]', '[data-cooling]', '[data-stop-or-cool]'
  ].join(',')
  const types = ['pointerdown', 'mousedown', 'touchstart', 'click']
  const heard = (event: Event) => {
    const point = 'changedTouches' in event ? (event as TouchEvent).changedTouches[0] : event as MouseEvent
    if (!point || !inPlace(point, place)) return
    const target = event.target as Element
    if (isStop(target) || target.closest?.(exceptions)) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  for (const type of types) window.addEventListener(type, heard, { capture: true, passive: false })
  window.setTimeout(() => {
    for (const type of types) window.removeEventListener(type, heard, true)
  }, 400)
}
