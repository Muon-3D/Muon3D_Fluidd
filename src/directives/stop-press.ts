import type { DirectiveOptions } from 'vue'

/**
 * A stop button acts on press (KAN-13583): the main mouse button sends as it goes down, which is also how a tap arrives
 * where there are no pointer events. The click that follows that press is not sent again. A click from the keyboard or a
 * screen reader, or one with no press before it, sends as ever. In doubt it sends: two stops are harmless, none is not.
 *
 * The printer is fixed as the button goes down (`aim`): every send that comes of that press goes to it, whatever the
 * list or the page does meanwhile. A keyboard click, or a click with no press before it, takes the current one.
 *
 * `v-stop-press="aim"`, where `aim(event)` returns the send for the printer of this moment; with no function it does nothing,
 * so the element's own click handling stands.
 */
type Shot = () => unknown
type Aim = ((event: Event) => Shot) | null | undefined

interface Held {
  aim: Aim
  unbind: () => void
}

const held = new WeakMap<Element, Held>()

function attach (el: HTMLElement, aim: Aim): Held {
  /** From a press until just after the next release: its click is the one already sent. */
  let pressed = false
  /** The window was left while pressed, and no release has been seen since: a click now is not known to be that press's. */
  let loose = false
  /** The send of the printer the pointer went down on, until that press is over. */
  let aimed: Shot | undefined
  /** Taken as the pointer went down, for the mouse events that follow it (a tap's come only as the finger lifts). */
  let early: Shot | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const take = (event: Event): Shot | undefined => {
    try {
      return state.aim?.(event)
    } catch (error) {
      console.error(error)
      return undefined
    }
  }
  const stopListening = () => {
    window.removeEventListener('mouseup', release, true)
    window.removeEventListener('blur', away)
    window.removeEventListener('mouseout', left)
  }
  const forget = () => {
    stopListening()
    clearTimeout(timer)
    pressed = false
    loose = false
    aimed = undefined
  }
  // The release is still listened for: the press's own click follows it.
  const away = () => {
    pressed = false
    loose = true
  }
  // The click comes right after the release, in the same turn: the mark goes just after it. Only the main button's
  // release ends the press, and with it the printer it was aimed at.
  const release = (event: MouseEvent) => {
    const over = event.button === 0
    if (over) {
      stopListening()
      loose = false
    }
    clearTimeout(timer)
    timer = setTimeout(() => {
      pressed = false
      if (over) aimed = undefined
    })
  }
  const left = (event: MouseEvent) => { if (!event.relatedTarget) away() }
  /** A new pointer going down starts over, and fixes the printer. */
  const point = (event: PointerEvent) => {
    aimed = undefined
    early = event.button === 0 ? take(event) : undefined
  }
  const cancel = () => {
    early = undefined
    forget()
  }

  const down = (event: MouseEvent) => {
    if (event.button !== 0 || !state.aim) return
    aimed = early ?? take(event)
    early = undefined
    // Nothing here may keep the stop from being sent; unmarked, the click only sends it once more.
    try {
      clearTimeout(timer)
      window.addEventListener('mouseup', release, true)
      window.addEventListener('blur', away)
      window.addEventListener('mouseout', left)
      pressed = true
      loose = false
    } catch {
      pressed = false
    }
    // Nothing sent: unmarked, so that the click tries again.
    try {
      const shot = aimed ?? take(event)
      if (shot) shot()
      else pressed = false
    } catch (error) {
      pressed = false
      console.error(error)
    }
  }
  const click = (event: MouseEvent) => {
    if (!state.aim) return
    const pointer = event.detail !== 0
    const shot = pointer && !loose ? aimed : undefined
    const own = pressed && pointer
    if (pointer) forget()
    if (own) return
    ;(shot ?? take(event))?.()
  }

  el.addEventListener('pointerdown', point)
  el.addEventListener('pointercancel', cancel)
  el.addEventListener('mousedown', down)
  el.addEventListener('click', click)
  el.addEventListener('dragend', forget)
  const state: Held = {
    aim,
    unbind: () => {
      forget()
      el.removeEventListener('pointerdown', point)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('mousedown', down)
      el.removeEventListener('click', click)
      el.removeEventListener('dragend', forget)
    }
  }
  return state
}

const stopPress: DirectiveOptions = {
  bind (el, binding) {
    held.set(el, attach(el, binding.value))
  },
  update (el, binding) {
    const state = held.get(el)
    if (state) state.aim = binding.value
  },
  unbind (el) {
    held.get(el)?.unbind()
    held.delete(el)
  }
}

export default stopPress
