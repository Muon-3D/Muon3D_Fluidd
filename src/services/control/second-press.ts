/**
 * The second press of a double one on a menu's three dots does nothing (KAN-13614). As the menu opens the page may
 * scroll, or narrow by its scrollbar, so the dots leave the place that was pressed and something else lies there: a
 * card's link, say, which would open that printer's page and take the menu, with Emergency stop in it, away.
 *
 * For DOUBLE_CLICK_MS after the menu was opened, while it is open, a click where the dots were presses nothing, whatever
 * is there by then. Once the menu has closed, by an entry taken or by any other press, every click counts again.
 * Never one on a stop, never one in a menu, which has a rule of its own (card-stop.ts), and never a key's.
 */
import { isStop } from '@/directives/stop-press'
import { DOUBLE_CLICK_MS, secondClick, type OpeningPress } from './card-stop'

type Place = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

const inPlace = (event: MouseEvent, { left, right, top, bottom }: Place) =>
  event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom

/** `opened` is the press that opens the menu, `dots` where its button is at that moment. Ends by itself. */
export function dropSecondPress (opened: OpeningPress, dots: Place, isOpen: () => boolean) {
  // A key opened it: there is no second press.
  if (!opened) return
  const until = opened.at + DOUBLE_CLICK_MS
  const heard = (event: MouseEvent) => {
    const target = event.target as Element | null
    if (!event.detail || !isOpen() || Date.now() >= until || !(inPlace(event, dots) || secondClick(event, opened))) return
    if (isStop(target) || target?.closest?.('[role="menu"]')) return
    event.stopImmediatePropagation()
    event.preventDefault()
  }
  // Captured on the window: before the page's links, and before what closes a menu at a click beside it.
  window.addEventListener('click', heard, true)
  setTimeout(() => window.removeEventListener('click', heard, true), DOUBLE_CLICK_MS)
}
