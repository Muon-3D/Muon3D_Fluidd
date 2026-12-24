import type { DirectiveOptions } from 'vue'
import type { DirectiveBinding } from 'vue/types/options'

/**
 * The emergency stop answers a touch as the finger lands (KAN-13510): a browser makes no click of a tap while another
 * finger is on the screen. The press is the button's own click, so whatever listens to it runs as ever; the browser's
 * click after that touch is called off, so one touch is one press. Mouse and keys: the click, untouched.
 *
 * Every new landing on a stop sends, except while a finger that landed on this same stop is still over it: fingers that
 * overlap on it are one press. A finger the system cancelled, one that slid off, one elsewhere on the screen, or one
 * from before the page lost focus holds nothing back. In doubt it sends: a second stop does no harm, a lost one does.
 *
 * `v-stop-on-landing` on a stop. `v-stop-on-landing.opener` on the button of a menu that holds one: one finger alone
 * opens it as it lifts (a list can still be scrolled), and only with another finger already down as it lands.
 * `="false"` leaves the element as it is.
 */
/** The clicks made here of a finger landing. */
const landings = new WeakSet<Event>()

/** Whether this click is a finger landing: a press of its own, which has already gone as the finger touched. */
export const isLanding = (event: Event) => landings.has(event)

type Landing = { on: boolean, start: (e: TouchEvent) => void, forget: () => void }
type Target = HTMLElement & { landing?: Landing }

function set (el: Target, binding: DirectiveBinding) {
  if (!el.landing) return
  el.landing.on = binding.value !== false
  // A shaking finger on a stop is not the start of a scroll.
  if (!binding.modifiers.opener) el.style.touchAction = el.landing.on ? 'none' : ''
}

function isOver (el: Element, finger: Touch) {
  const { left, right, top, bottom } = el.getBoundingClientRect()
  return finger.clientX >= left && finger.clientX <= right && finger.clientY >= top && finger.clientY <= bottom
}

export const stopOnLanding: DirectiveOptions = {
  bind (el: Target, binding) {
    /** The fingers that landed here: their browser click is called off. True while one may still hold back another. */
    const pressed = new Map<number, boolean>()
    const landing: Landing = {
      on: true,
      start: event => {
        for (const finger of Array.from(event.changedTouches)) pressed.delete(finger.identifier)
        if (!landing.on || (binding.modifiers.opener && event.touches.length < 2)) return
        // A finger that joins one still over this button presses nothing more. Identifiers are reused, so the finger
        // must also have started on this button; where it is now is read from the event.
        const held = Array.from(event.touches).some(finger =>
          pressed.get(finger.identifier) === true && el.contains(finger.target as Node) && isOver(el, finger))
        for (const finger of Array.from(event.changedTouches)) pressed.set(finger.identifier, true)
        if (held) return
        const { clientX, clientY } = event.changedTouches[0]
        const press = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX, clientY })
        landings.add(press)
        el.dispatchEvent(press)
      },
      forget: () => pressed.forEach((_, finger) => pressed.set(finger, false))
    }
    el.landing = landing
    el.addEventListener('touchstart', landing.start, { passive: true })
    el.addEventListener('touchcancel', event => {
      for (const finger of Array.from(event.changedTouches)) pressed.delete(finger.identifier)
    })
    window.addEventListener('blur', landing.forget)
    document.addEventListener('visibilitychange', landing.forget)
    // Stays after unbind: the finger may lift after its own press has taken the button away.
    el.addEventListener('touchend', event => {
      const lifted = Array.from(event.changedTouches).filter(finger => pressed.delete(finger.identifier))
      if (lifted.length && event.cancelable) event.preventDefault()
    }, { passive: false })
    set(el, binding)
  },
  update: set,
  unbind (el: Target) {
    if (el.landing) {
      el.removeEventListener('touchstart', el.landing.start)
      window.removeEventListener('blur', el.landing.forget)
      document.removeEventListener('visibilitychange', el.landing.forget)
    }
    delete el.landing
  }
}
