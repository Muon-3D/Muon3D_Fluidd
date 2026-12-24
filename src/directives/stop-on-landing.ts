import type { DirectiveOptions } from 'vue'
import type { DirectiveBinding } from 'vue/types/options'

/**
 * The emergency stop answers a touch as the finger lands (KAN-13510): a browser makes no click of a tap while another
 * finger is on the screen. The press is the button's own click, so whatever listens to it runs as ever; the browser's
 * click after that touch is called off, so one touch is one press, and fingers that overlap on the same stop are one
 * press together. Mouse and keys: the click, untouched.
 *
 * `v-stop-on-landing` on a stop. `v-stop-on-landing.opener` on the button of a menu that holds one: one finger alone
 * opens it as it lifts (a list can still be scrolled), and only with another finger already down as it lands.
 * `="false"` leaves the element as it is.
 */
type Landing = { on: boolean, start: (e: TouchEvent) => void }
type Target = HTMLElement & { landing?: Landing }

function set (el: Target, binding: DirectiveBinding) {
  if (!el.landing) return
  el.landing.on = binding.value !== false
  // A shaking finger on a stop is not the start of a scroll.
  if (!binding.modifiers.opener) el.style.touchAction = el.landing.on ? 'none' : ''
}

export const stopOnLanding: DirectiveOptions = {
  bind (el: Target, binding) {
    /** The fingers whose press was made as they landed. */
    const pressed = new Set<number>()
    const landing: Landing = {
      on: true,
      start: event => {
        for (const finger of Array.from(event.changedTouches)) pressed.delete(finger.identifier)
        if (!landing.on || (binding.modifiers.opener && event.touches.length < 2)) return
        // A finger that joins one still down on this button presses nothing more.
        const held = Array.from(event.touches).some(finger => pressed.has(finger.identifier))
        for (const finger of Array.from(event.changedTouches)) pressed.add(finger.identifier)
        if (held) return
        const { clientX, clientY } = event.changedTouches[0]
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX, clientY }))
      }
    }
    el.landing = landing
    el.addEventListener('touchstart', landing.start, { passive: true })
    // Stays after unbind: the finger may lift after its own press has taken the button away.
    el.addEventListener('touchend', event => {
      const lifted = Array.from(event.changedTouches).filter(finger => pressed.delete(finger.identifier))
      if (lifted.length && event.cancelable) event.preventDefault()
    }, { passive: false })
    set(el, binding)
  },
  update: set,
  unbind (el: Target) {
    if (el.landing) el.removeEventListener('touchstart', el.landing.start)
    delete el.landing
  }
}
