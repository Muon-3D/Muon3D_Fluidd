/* eslint-disable vue/one-component-per-file -- small ones, without templates */
/**
 * Parts of the shell that the first page does not show (KAN-13770): each has a file of its own, fetched beside the first
 * page or when it is opened. Until it is there, everything here holds (KAN-13865):
 *
 * - Nothing that asks for a part is lost while it is on its way.
 * - What a person types from the press that opens it on is meant for it, never for the page: the page's own keys move and
 *   heat the printer. So those keys are dropped until it can take them, or could not be fetched. Esc, a press anywhere, or
 *   ten seconds give up waiting. The emergency stop is never held up: its own key, its buttons, and Tab, which leads there.
 * - A file that could not be fetched is said in words, and the next press asks for it again.
 *
 * Never use this for the emergency stop, for what the printer asks or says, for Pause and Stop print, or for what brings a
 * lost connection back: those are in the first file, and the build fails if one is not (vite.config.startup.ts).
 */
import Vue, { type VNode } from 'vue'
import { isStop } from '@/directives/stop-press'
import { EventBus } from '@/eventBus'
import { eventTargetIsContentEditable, keyboardEventToKeyboardShortcut } from '@/util/event-helpers'

type Loaded = { default: typeof Vue }
type Load = () => Promise<Loaded>

const NOT_LOADED = "Couldn't load this. Try again."
/** How long a part may take before the page says that it is on its way. */
const SAY_AFTER_MS = 400
const STILL_TYPED_MS = 1000
const WAIT_AT_MOST_MS = 10_000

/** One of the parts in late-parts.ts, by its name. */
export const part = (name: keyof typeof import('./late-parts')): Load => () =>
  import('./late-parts').then(parts => ({ default: parts[name] as unknown as typeof Vue }))

/** The part itself. The page's own recovery answers a failed file with nothing at all: that is a failure too. */
async function fetched (load: Load): Promise<typeof Vue> {
  const found = (await load())?.default
  if (!found) throw new Error('A part of the page could not be loaded')
  return found
}

/** What presses a stop that has the focus, or the dots that hold one, and moves in the menu they open. */
const PRESSES = ['Enter', ' ', 'ArrowUp', 'ArrowDown']

/** The header's dots; and a card's on All printers, the only way to that printer's stop there. */
export const DOTS = '[data-stop-menu], .printer-more'
/** What a card's dots open: the arrows lead to its stop, and only the stop itself is pressed there. */
const CARD_MENUS = '.home-card-menu, .menu-with-stop'

function onAStop ({ target }: Event): boolean {
  return target instanceof Element && (isStop(target) || !!target.closest(DOTS))
}

const movesInACardMenu = ({ key, target }: KeyboardEvent): boolean =>
  key.startsWith('Arrow') && target instanceof Element && !!target.closest(CARD_MENUS)

/** Never held: the stop's key (App.vue, onStopKey), a press of a stop by keyboard, and Tab. A letter typed there is. */
function getsThrough (event: KeyboardEvent): boolean {
  return event.key === 'Tab' || keyboardEventToKeyboardShortcut(event) === 'Ctrl+Shift+E' ||
    (PRESSES.includes(event.key) && onAStop(event)) || movesInACardMenu(event)
}

/** What is waited for: each with how to give it up. */
const waiting = new Set<() => void>()

const giveAllUp = () => { for (const giveUp of [...waiting]) giveUp() }

function onKeyDown (event: KeyboardEvent): void {
  if (getsThrough(event)) return
  event.stopImmediatePropagation()
  const key = event.key.toLowerCase()
  // The browser's own commands, copy or reload, go on working; Enter and Ctrl K would do something to the page or leave it.
  if (!(event.ctrlKey || event.metaKey) || key === 'enter' || key === 'k') event.preventDefault()
  if (key === 'escape') giveAllUp()
}

/** Firefox presses a button as Space is let go. Others still hear it: a key held for a move ends with this. */
function onKeyUp (event: KeyboardEvent): void {
  if (event.key === ' ' && !onAStop(event)) event.preventDefault()
}

/** Keeps the keys from the page until the answer is called. */
export function holdKeys (giveUp: () => void): () => void {
  endStillTyped?.()
  if (!waiting.size) {
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    // The press that opened it came before this. A phone has no Esc.
    window.addEventListener('pointerdown', giveAllUp, true)
  }
  waiting.add(giveUp)
  const limit = setTimeout(() => {
    sayNotLoaded()
    dropWhatIsStillTyped()
    giveUp()
  }, WAIT_AT_MOST_MS)
  return () => {
    clearTimeout(limit)
    if (!waiting.delete(giveUp) || waiting.size) return
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('pointerdown', giveAllUp, true)
  }
}

const sayNotLoaded = () => EventBus.$emit(NOT_LOADED, { type: 'warning', timeout: 5000 })

/** Ends what dropWhatIsStillTyped began, if anything. */
let endStillTyped: (() => void) | null = null

/**
 * It could not be fetched, and that can be known at once, while the person still types what was meant for it. So plain keys
 * are dropped until there has been a second without one: a sentence is dropped to its end. The press that asks again,
 * Ctrl K, gets through, and a press anywhere ends it: what is typed after that is meant for where it went.
 */
function dropWhatIsStillTyped (): void {
  endStillTyped?.()
  const end = () => {
    clearTimeout(quiet)
    window.removeEventListener('keydown', drop, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('pointerdown', end, true)
    endStillTyped = null
  }
  const drop = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || getsThrough(event)) return
    event.stopImmediatePropagation()
    event.preventDefault()
    clearTimeout(quiet)
    quiet = setTimeout(end, STILL_TYPED_MS)
  }
  let quiet = setTimeout(end, STILL_TYPED_MS)
  window.addEventListener('keydown', drop, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('pointerdown', end, true)
  endStillTyped = end
}

/** Once a box has the focus that had not before; half a second after it is drawn for a part that has none. */
function onceItTakesKeys (done: () => void): void {
  const before = document.activeElement
  let looks = 25
  const look = () => {
    const now = document.activeElement
    if (!looks-- || (now !== before && eventTargetIsContentEditable({ target: now } as unknown as Event))) done()
    else setTimeout(look, 20)
  }
  look()
}

/** It is there, and its keys are held on until it takes them. Esc or a press now ends only that: it stays open. */
function holdUntilItTakesKeys (): void {
  const release = holdKeys(() => release())
  onceItTakesKeys(release)
}

/** "Opening…", once it takes long enough to be noticed. */
const Opening = Vue.extend({
  name: 'LateOpening',
  props: { inline: Boolean },
  data: () => ({ shown: false }),
  created () {
    const timer = setTimeout(() => { this.shown = true }, SAY_AFTER_MS)
    this.$once('hook:beforeDestroy', () => clearTimeout(timer))
  },
  render (h): VNode {
    if (!this.shown) return h()
    return h('div', {
      class: ['late-opening', { 'late-opening--inline': this.inline }],
      attrs: { role: 'status', 'data-tid': 'late-opening' }
    }, ['Opening…', this.inline ? h() : h('span', ' Esc cancels')])
  }
})

/**
 * A part that others call through the app's bus (`events`), or by a key (`key` names the event a key stands for).
 * What is called before it has arrived is handed on when it has. `keys`: what is typed after the call is meant for it.
 */
export function calledFor (load: Load, events: string[], { key, keys = false }: { key?: (event: KeyboardEvent, store: { state: any }) => string | null, keys?: boolean } = {}) {
  return Vue.extend({
    name: 'CalledFor',
    data: () => ({ part: null as typeof Vue | null, asked: false }),
    created () {
      let calls: Array<[string, unknown[]]> = []
      let fetching = false
      let release: (() => void) | null = null
      const settle = () => {
        release?.()
        release = null
        this.asked = false
      }
      const giveUp = () => {
        calls = []
        settle()
      }
      const fetchPart = () => {
        if (fetching) return
        fetching = true
        fetched(load).then(found => {
          this.part = found
          // Drawn in the next tick; from then on it listens itself.
          this.$nextTick(() => {
            stop()
            for (const [event, args] of calls) EventBus.bus.$emit(event, ...args)
            if (release) holdUntilItTakesKeys()
            giveUp()
          })
        }, () => {
          fetching = false
          if (calls.length) sayNotLoaded()
          if (release) dropWhatIsStillTyped()
          giveUp()
        })
      }
      const heard = events.map(event => [event, (...args: unknown[]) => {
        calls.push([event, args])
        this.asked = true
        if (keys && !release) release = holdKeys(giveUp)
        fetchPart()
      }] as const)
      const onKey = (event: KeyboardEvent) => {
        const name = key?.(event, this.$store)
        if (!name) return
        event.preventDefault()
        EventBus.bus.$emit(name)
      }
      const stop = () => {
        heard.forEach(([event, listener]) => EventBus.bus.$off(event, listener))
        window.removeEventListener('keydown', onKey)
      }
      heard.forEach(([event, listener]) => EventBus.bus.$on(event, listener))
      window.addEventListener('keydown', onKey)
      this.$once('hook:beforeDestroy', () => {
        stop()
        giveUp()
      })
      fetchPart()
    },
    render (h): VNode {
      if (this.part) return h(this.part)
      return this.asked ? h(Opening) : h()
    }
  })
}

/**
 * A dialog or menu that is there while it is open (`v-model`, `visible`, or a `v-if` alone), fetched as it opens. Where it
 * cannot be fetched it closes again (`input`, false). `inline`: inside a menu that is open already, and takes no typing.
 */
export function opened (load: Load, { inline = false } = {}) {
  return Vue.extend({
    name: 'OpenedLate',
    inheritAttrs: false,
    data: () => ({ part: null as typeof Vue | null, release: null as (() => void) | null }),
    computed: {
      open (): boolean { return this.$attrs.value as unknown !== false && this.$attrs.visible as unknown !== false }
    },
    watch: {
      open: { immediate: true, handler (open: boolean) { if (open) this.fetchPart(); else this.settle() } }
    },
    beforeDestroy () { this.settle() },
    methods: {
      settle () {
        this.release?.()
        this.release = null
      },
      close () {
        this.settle()
        this.$emit('input', false)
      },
      fetchPart () {
        if (this.part || this.release) return
        this.release = inline ? () => {} : holdKeys(() => this.close())
        fetched(load).then(found => {
          this.part = found
          this.$nextTick(() => {
            if (this.release && !inline) holdUntilItTakesKeys()
            this.settle()
          })
        }, () => {
          // Closed or given up meanwhile: nobody waits for it any more.
          if (!this.release) return
          sayNotLoaded()
          if (!inline) dropWhatIsStillTyped()
          this.close()
        })
      }
    },
    render (h): VNode {
      if (this.part) return h(this.part, { attrs: this.$attrs, on: this.$listeners })
      return this.open ? h(Opening, { props: { inline } }) : h()
    }
  })
}

/**
 * A part of a page that is there as soon as the page draws it, such as a page's own buttons in its header (KAN-15204):
 * nothing until it has been fetched, and at once every time after. Where it cannot be fetched that is said where it would
 * be, and a press there asks again.
 */
export function beside (load: Load) {
  let got: typeof Vue | null = null
  return Vue.extend({
    name: 'BesideLate',
    inheritAttrs: false,
    data: () => ({ part: got, failed: false }),
    created () { if (!this.part) this.fetchPart() },
    methods: {
      fetchPart () {
        this.failed = false
        fetched(load).then(found => { this.part = got = found }, () => { this.failed = true })
      }
    },
    render (h): VNode {
      if (this.part) return h(this.part, { attrs: this.$attrs, on: this.$listeners })
      if (!this.failed) return h()
      return h('button', {
        class: 'cbtn cbtn--ghost',
        attrs: { type: 'button', 'data-tid': 'late-failed' },
        on: { click: () => this.fetchPart() }
      }, [NOT_LOADED])
    }
  })
}
