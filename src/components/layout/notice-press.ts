import { isStop } from '@/directives/stop-press'

export const HANDS_OFF_MS = 600
export const layer = '.v-dialog__content, .v-menu__content, .home-card-menu'
export const stops = '[data-action="estop"], [data-tid="estop"], [data-tid="command-estop"]'

interface Finger { target: Element, cancelUntil: number, cleanup: () => void }

const button = 'button, a[href], [role="button"], [role="menuitem"], [role="option"]'
// A single finger on an opener still has a browser click to come. If covered
// while down, that click must not turn into a mousedown on Try again.
const ordinary = (el: Element) => !isStop(el) && !el.closest(stops)

/** Only a press already down when its layer will move or its button will be
 * covered belongs to the old layout. Never intercept a stop or a fresh press. */
export function noticePress () {
  const pointers = new Map<number, Element>()
  const fingers = new Map<number, Finger>()
  const mouse = new Map<number, number>()
  let released: number | undefined

  function land (event: PointerEvent) {
    if (event.pointerId === released) released = undefined
    if (event.pointerType === 'touch' || !(event.target instanceof Element)) return
    const target = event.target.closest(button)
    if (target && ordinary(target)) pointers.set(event.pointerId, target)
  }

  // Cancel the browser's compatibility mouse events at their source, before
  // even mousedown. Touch identifiers and pointer ids are unrelated. Listen
  // on the original target because it may have left the page before lift.
  function start (event: TouchEvent) {
    for (const { identifier, target } of Array.from(event.changedTouches)) {
      fingers.get(identifier)?.cleanup()
      if (!(target instanceof Element)) continue
      const control = target.closest(button)
      if (!control || !ordinary(control)) continue
      const cleanup = () => {
        fingers.delete(identifier)
        target.removeEventListener('touchend', finish, true)
        target.removeEventListener('touchcancel', finish, true)
      }
      const finish = (event: Event) => {
        if (!Array.from((event as TouchEvent).changedTouches).some(t => t.identifier === identifier)) return
        cleanup()
        if (event.type === 'touchend' && event.cancelable && Date.now() < finger.cancelUntil) event.preventDefault()
      }
      const finger = { target: control, cancelUntil: 0, cleanup }
      fingers.set(identifier, finger)
      target.addEventListener('touchend', finish, { capture: true, passive: false })
      target.addEventListener('touchcancel', finish, true)
    }
  }

  function arrive (notice: DOMRect) {
    const until = Date.now() + HANDS_OFF_MS
    const affected = (el: Element) => {
      if (!el.isConnected || el.closest('.v-dialog__content, .home-card-menu')) return true
      if (el.closest('.v-menu__content')?.querySelector(`${stops}, .muon-switcher`)) return true
      const r = el.getBoundingClientRect()
      return r.left < notice.right && r.right > notice.left && r.top < notice.bottom && r.bottom > notice.top
    }
    for (const finger of fingers.values()) if (affected(finger.target)) finger.cancelUntil = until
    for (const [id, el] of pointers) if (affected(el)) mouse.set(id, until)
  }

  function lift (event: PointerEvent, resizing: boolean) {
    const id = event.pointerId
    const el = pointers.get(id)
    const outside = resizing && el?.closest('.stop-notice') && !el.contains(event.target as Node)
    if (event.type === 'pointerup' && (outside || Date.now() < (mouse.get(id) ?? 0))) released = id
    pointers.delete(id)
    mouse.delete(id)
  }

  function click (event: MouseEvent) {
    if (released === undefined || !event.detail || (event as PointerEvent).pointerId !== released) return
    released = undefined
    if (event.target instanceof Element && !ordinary(event.target)) return
    event.stopImmediatePropagation()
    event.preventDefault()
  }

  function reset () {
    released = undefined
    mouse.clear()
    pointers.clear()
    fingers.forEach(finger => finger.cleanup())
  }

  window.addEventListener('touchstart', start, { capture: true, passive: true })
  window.addEventListener('click', click, true)
  return {
    land,
    lift,
    arrive,
    reset,
    destroy () {
      reset()
      window.removeEventListener('touchstart', start, true)
      window.removeEventListener('click', click, true)
    }
  }
}
