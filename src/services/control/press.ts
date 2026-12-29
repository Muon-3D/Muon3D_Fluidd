import { pressExpired } from '@/services/setup-anim/readiness'

export type Expired = () => boolean
const presses = new WeakMap<EventTarget, Expired>()

function begin (event: KeyboardEvent | PointerEvent) {
  if ('key' in event && (event.repeat || !['Enter', ' '].includes(event.key))) return
  if (event.currentTarget) presses.set(event.currentTarget, pressExpired())
}

function cancel (event: PointerEvent) {
  if (event.currentTarget) presses.set(event.currentTarget, () => true)
}

/** Only command controls listen. A click or submit consumes its own down event. */
export const commandPress = {
  bind (el: HTMLElement, binding: { value?: boolean }) {
    if (binding.value === false) return
    el.addEventListener('pointerdown', begin)
    el.addEventListener('keydown', begin)
    el.addEventListener('pointercancel', cancel)
  },
  unbind (el: HTMLElement) {
    el.removeEventListener('pointerdown', begin)
    el.removeEventListener('keydown', begin)
    el.removeEventListener('pointercancel', cancel)
    presses.delete(el)
  }
}

/** Assistive activation and programmatic calls need not have a preceding down event. */
export function pressFor (event?: Event): Expired {
  return pressOn(event?.currentTarget)
}

export function pressOn (target?: EventTarget | null): Expired {
  const expired = target && presses.get(target)
  if (target) presses.delete(target)
  return expired || pressExpired()
}
