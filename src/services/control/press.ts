import { pressExpired } from '@/services/setup-anim/readiness'
import { interruptMark } from '@/services/print-start/interrupt'

export type Expired = () => boolean
const presses = new WeakMap<EventTarget, { expired: Expired, mark: number }>()

function begin (event: KeyboardEvent | PointerEvent) {
  const target = event.currentTarget
  if (!target) return
  if ('key' in event) {
    if (!['Enter', ' '].includes(event.key)) return
    if (event.repeat) {
      // A control that sends on keyup still needs the original clock. A
      // button that already used it cannot turn auto-repeat into a new press.
      if (!presses.has(target)) cancel(event)
      return
    }
  }
  presses.set(target, { expired: pressExpired(), mark: interruptMark() })
}

function cancel (event: Event) {
  if (event.currentTarget) presses.set(event.currentTarget, { expired: () => true, mark: interruptMark() })
}

/** Only command controls listen. A click or submit consumes its own down event. */
export const commandPress = {
  bind (el: HTMLElement, binding: { value?: boolean }) {
    if (binding.value === false) return
    el.addEventListener('pointerdown', begin)
    // A child can submit a keyboard shortcut before keydown bubbles.
    el.addEventListener('keydown', begin, true)
    el.addEventListener('pointercancel', cancel)
  },
  unbind (el: HTMLElement) {
    el.removeEventListener('pointerdown', begin)
    el.removeEventListener('keydown', begin, true)
    el.removeEventListener('pointercancel', cancel)
    presses.delete(el)
  }
}

/** Assistive activation and programmatic calls need not have a preceding down event. */
export function pressFor (event?: Event): Expired {
  const target = event?.currentTarget
  // The console form captures Enter before the textarea submits it.
  return pressOn(event && 'key' in event && target instanceof HTMLTextAreaElement && target.form ? target.form : target)
}

export function pressOn (target?: EventTarget | null): Expired {
  const press = target && presses.get(target)
  if (target) presses.delete(target)
  if (!press) return pressExpired()
  return press.mark === interruptMark() ? press.expired : () => true
}
