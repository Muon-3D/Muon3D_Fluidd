import { isStop } from '@/directives/stop-press'
import { DOUBLE_CLICK_MS } from './card-stop'
import { inPlace } from './second-press'

/**
 * The second press of a double one on buttons that have just gone does nothing to what lies there now. Only inside the
 * place they had, for as long as a double press takes, and only to the page itself: never to what opened above it, to a
 * stop, a pause or anything that cools. A press that began in that time is dropped with its release, however late and
 * wherever it is let go. Another page ends it.
 */
export function dropNumberPress (place: DOMRect) {
  const exceptions = [
    '.app-header__stop', '.header-stop', '.stop-notice', '[data-stop-row]', '[data-tid$="-stop"]', '[data-tid$="estop"]',
    '[data-tid="command-cancel"]', '[data-tid$="cool-down"]', '[data-tid="quick-cool"]', '[data-tid="m1-heat-off"]',
    '[data-tid="heater-off"]', '[data-cooling]', '[data-stop-or-cool]',
    // There again only after something new was typed.
    '[data-tid="number-actions"]'
  ].join(',')
  const types = ['pointerdown', 'mousedown', 'touchstart', 'click']
  const page = location.href
  let held = false
  let over = false
  const end = () => {
    for (const type of types) window.removeEventListener(type, heard, true)
  }
  const heard = (event: Event) => {
    const down = event.type !== 'click'
    // A key's click has no place, and another button of the mouse presses nothing.
    if ((!down && !(event as MouseEvent).detail) || (event as MouseEvent).button > 0) return
    // Left for another page, or a new press after the time: everything counts again.
    if (location.href !== page || (over && down)) return end()
    const point = 'changedTouches' in event ? (event as TouchEvent).changedTouches[0] : event as MouseEvent
    const target = event.target as Element
    const late = held && !down
    held = false
    if (!late && (!point || !inPlace(point, place))) return
    if (isStop(target) || target.closest?.(exceptions) || document.querySelector('.muon-content')?.contains(target) === false) return
    event.preventDefault()
    event.stopImmediatePropagation()
    held = down
    if (over) end()
  }
  for (const type of types) window.addEventListener(type, heard, { capture: true, passive: false })
  window.setTimeout(() => {
    over = true
    if (!held) end()
  }, DOUBLE_CLICK_MS)
}
