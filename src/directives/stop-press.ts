import type { DirectiveOptions } from 'vue'

/**
 * A stop button acts on press (KAN-13583): the main mouse button sends as it goes down, which is also how a tap arrives
 * where there are no pointer events. The click that follows that press is not sent again. A click from the keyboard or a
 * screen reader, or one with no press before it, sends as ever. In doubt it sends: two stops are harmless, none is not.
 *
 * `v-stop-press="send"`; with no function it does nothing, so the element's own click handling stands.
 */
type Send = ((event: Event) => unknown) | null | undefined

interface Held {
  send: Send
  unbind: () => void
}

const held = new WeakMap<Element, Held>()

function attach (el: HTMLElement, send: Send): Held {
  /** From a press until just after the next release: its click is the one already sent. */
  let pressed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const stopListening = () => {
    window.removeEventListener('mouseup', release, true)
    window.removeEventListener('blur', forget)
    window.removeEventListener('mouseout', left)
  }
  const forget = () => {
    stopListening()
    clearTimeout(timer)
    pressed = false
  }
  // The click comes right after the release, in the same turn: the mark goes just after it.
  const release = () => {
    stopListening()
    clearTimeout(timer)
    timer = setTimeout(() => { pressed = false })
  }
  const left = (event: MouseEvent) => { if (!event.relatedTarget) forget() }

  const down = (event: MouseEvent) => {
    if (event.button !== 0 || !state.send) return
    // Nothing here may keep the stop from being sent; unmarked, the click only sends it once more.
    try {
      clearTimeout(timer)
      window.addEventListener('mouseup', release, true)
      window.addEventListener('blur', forget)
      window.addEventListener('mouseout', left)
      pressed = true
    } catch {
      pressed = false
    }
    state.send(event)
  }
  const click = (event: MouseEvent) => {
    if (!state.send) return
    if (pressed && event.detail !== 0) return forget()
    state.send(event)
  }

  el.addEventListener('mousedown', down)
  el.addEventListener('click', click)
  const state: Held = {
    send,
    unbind: () => {
      forget()
      el.removeEventListener('mousedown', down)
      el.removeEventListener('click', click)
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
    if (state) state.send = binding.value
  },
  unbind (el) {
    held.get(el)?.unbind()
    held.delete(el)
  }
}

export default stopPress
