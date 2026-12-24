import type { DirectiveOptions } from 'vue'
import { stopNotSent } from '@/services/control/emergency-stop'
import { isLanding } from './stop-on-landing'

/**
 * A stop button acts on press (KAN-13583): the main mouse button sends as it goes down, which is also how a tap arrives
 * where there are no pointer events. The click that follows that press is not sent again. A click from the keyboard or a
 * screen reader, or one with no press before it, sends as ever. In doubt it sends: two stops are harmless, none is not.
 *
 * The printer is fixed as the button goes down (`aim`): every send that comes of that press goes to it, whatever the
 * list or the page does meanwhile. A keyboard click, or a click with no press before it, takes the current one.
 *
 * A finger that lands on a stop is `v-stop-on-landing`'s, which every stop has beside this: its click is a press of its
 * own, for the printer the stop is for as the finger lands.
 *
 * `v-stop-press="aim"`, where `aim(event)` returns the send for the printer of this moment; with no function it does nothing,
 * so the element's own click handling stands.
 */
/** `printer`: the name of the one it goes to, for the notice when it can't be sent. */
export type Shot = (() => unknown) & { printer?: string }
type Aim = ((event: Event) => Shot | null | undefined) | null | undefined

interface Held {
  aim: Aim
  unbind: () => void
}

const held = new WeakMap<Element, Held>()

/** Whether a press here is a stop's: on an element that sends one, or inside it. */
export function isStop (target: Element | null): boolean {
  for (let el = target; el; el = el.parentElement) if (held.get(el)?.aim) return true
  return false
}

/** A target taken at pointer-down longer ago than this is asked for again. */
const EARLY_MS = 1000
/** A press is over after this long at the latest. */
const PRESS_MS = 10_000

/** How long after a touch the mouse events of it may still come. */
const TOUCH_MS = 1000

/** A finger or a pen: not the pointer of a mouse press that may be held. */
const another = (event: Event) => ['touch', 'pen'].includes((event as PointerEvent).pointerType)

/** Nothing could be sent: said at once, in the stop notice. Saying it must not break anything else. */
function unsent (error: unknown, printer?: string) {
  console.error(error)
  try {
    stopNotSent(printer)
  } catch (failed) {
    console.error(failed)
  }
}

function attach (el: HTMLElement, aim: Aim): Held {
  /** From a press until just after the next release: its click is the one already sent. */
  let pressed = false
  /** The window was left while pressed, and no release has been seen since: a click now is not known to be that press's. */
  let loose = false
  /** A finger or a pen went down here while the mouse was held: the next click is its own press. */
  let second = false
  /** The notice has said for this press that nothing was sent. */
  let said = false
  /** The press held is a touch's own mouse events, and when a touch was last seen. */
  let byTouch = false
  let touchedAt = 0
  let limit: ReturnType<typeof setTimeout> | undefined
  /** The send of the printer the pointer went down on, until that press is over. */
  let aimed: Shot | undefined
  /** Taken as the pointer went down, for the mouse events that follow it (a tap's come only as the finger lifts). */
  let early: Shot | undefined
  let earlyAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const take = (event: Event): Shot | undefined => {
    try {
      return state.aim?.(event) ?? undefined
    } catch (error) {
      console.error(error)
      return undefined
    }
  }
  /** Sends by `shot`, else by a target taken now. */
  const fire = (shot: Shot | undefined, event: Event) => {
    let send = shot
    const failed = (error: unknown) => {
      pressed = false
      if (said) console.error(error)
      else unsent(error, send?.printer)
      said = true
    }
    try {
      send ??= take(event)
      if (!send) return failed(new Error('No stop to send'))
      const sent = send() as PromiseLike<unknown> | undefined
      if (typeof sent?.then === 'function') sent.then(undefined, failed)
    } catch (error) {
      failed(error)
    }
  }
  const stopListening = () => {
    window.removeEventListener('mouseup', release, true)
    window.removeEventListener('blur', away)
    window.removeEventListener('mouseout', left)
    window.removeEventListener('mousemove', moved, true)
    window.removeEventListener('pointerdown', again, true)
    window.removeEventListener('touchstart', touching, true)
    window.removeEventListener('touchend', touching, true)
    clearTimeout(limit)
  }
  const forget = () => {
    stopListening()
    clearTimeout(timer)
    pressed = false
    loose = false
    said = false
    aimed = undefined
  }
  /** The mouse events a browser makes of a touch: they say nothing about a press the mouse holds. */
  const fromTouch = (event: Event) =>
    (event as { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents === true ||
    Date.now() - touchedAt < TOUCH_MS
  const stray = (event: Event) => !byTouch && fromTouch(event)
  const touching = () => { touchedAt = Date.now() }
  // Left, but perhaps still held: the release is still listened for, and until it is seen a click is not this press's.
  const away = () => { loose = true }
  /** A move with no button held: it was released where this page did not see it. */
  const moved = (event: MouseEvent) => { if (event.buttons === 0 && !stray(event)) forget() }
  /** The mouse going down again, anywhere. A finger or a pen elsewhere leaves a held mouse press alone. */
  const again = (event: Event) => {
    if (another(event)) touching()
    else forget()
  }
  // The click comes right after the release, in the same turn: the mark goes just after it. Only the main button's
  // release ends the press, and with it the printer it was aimed at.
  const release = (event: MouseEvent) => {
    if (stray(event)) return
    const over = event.button === 0
    if (over) {
      stopListening()
      loose = false
    }
    clearTimeout(timer)
    timer = setTimeout(() => {
      pressed = false
      if (over) {
        aimed = undefined
        said = false
      }
    })
  }
  const left = (event: MouseEvent) => { if (!event.relatedTarget && !stray(event)) away() }
  /** A pointer going down on the button fixes the printer for the mouse events that follow. */
  const point = (event: PointerEvent) => {
    second = pressed && another(event)
    early = event.button === 0 ? take(event) : undefined
    earlyAt = Date.now()
  }
  const cancel = (event: Event) => {
    early = undefined
    second = false
    if (!another(event)) forget()
  }

  const down = (event: MouseEvent) => {
    if (event.button !== 0 || !state.aim) return
    aimed = (Date.now() - earlyAt <= EARLY_MS ? early : undefined) ?? take(event)
    early = undefined
    said = false
    byTouch = false
    // Nothing here may keep the stop from being sent; unmarked, the click only sends it once more.
    try {
      clearTimeout(timer)
      clearTimeout(limit)
      limit = setTimeout(forget, PRESS_MS)
      window.addEventListener('mouseup', release, true)
      window.addEventListener('mousemove', moved, true)
      window.addEventListener('pointerdown', again, true)
      window.addEventListener('touchstart', touching, true)
      window.addEventListener('touchend', touching, true)
      byTouch = fromTouch(event)
      window.addEventListener('blur', away)
      window.addEventListener('mouseout', left)
      pressed = true
      loose = false
      second = false
    } catch {
      pressed = false
    }
    // Nothing sent: unmarked, so that the click tries again.
    fire(aimed, event)
  }
  const click = (event: MouseEvent) => {
    if (!state.aim) return
    // Never the click of a press the mouse holds meanwhile, which stays as it is.
    if (isLanding(event)) {
      const told = said
      second = false
      early = undefined
      said = false
      fire(undefined, event)
      said = told
      return
    }
    const pointer = event.detail !== 0
    if (pointer && second) {
      second = false
      said = false
      fire(undefined, event)
      said = false
      return
    }
    const shot = pointer && !loose ? aimed : undefined
    // Only the press's own click knows that the notice has said it for this press.
    const told = pointer && !loose && said
    const own = pressed && pointer && !loose
    if (pointer) forget()
    said = told
    if (!own) fire(shot, event)
    said = false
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

/**
 * For a stop that is a Vuetify list entry: it hands Enter on as its own `click` event with no click on the element. Made
 * one here, so that a key's press goes the way every press goes. A real click is heard by the directive itself.
 */
export function enterPress (event: Event) {
  if (event.type !== 'click') ((event.currentTarget ?? event.target) as HTMLElement).click()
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
