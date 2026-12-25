/* eslint-disable vue/one-component-per-file -- small ones, without templates */
/**
 * Parts of the shell that the first page does not show (KAN-13770): each has a file of its own, fetched beside the first
 * page or when it is opened. Until it is there, everything here holds (KAN-13865):
 *
 * - Nothing that asks for a part is lost while it is on its way.
 * - What a person types from the press that opens it on is meant for it, never for the page: the page's own keys move and
 *   heat the printer. So those keys are dropped until it can take them, or could not be fetched. Esc gives up waiting.
 * - A file that could not be fetched is said in words, and the next press asks for it again.
 *
 * Never use this for the emergency stop, for what the printer asks or says, for Pause and Stop print, or for what brings a
 * lost connection back: those are in the first file, and the build fails if one is not (vite.config.startup.ts).
 */
import Vue, { type VNode } from 'vue'
import { EventBus } from '@/eventBus'
import { eventTargetIsContentEditable, keyboardEventToKeyboardShortcut } from '@/util/event-helpers'

type Loaded = { default: typeof Vue }
type Load = () => Promise<Loaded>

const NOT_LOADED = "Couldn't load this. Try again."
/** How long a part may take before the page says that it is on its way. */
const SAY_AFTER_MS = 400
const STILL_TYPED_MS = 1000

/** One of the parts in late-parts.ts, by its name. */
export const part = (name: keyof typeof import('./late-parts')): Load => () =>
  import('./late-parts').then(parts => ({ default: parts[name] as unknown as typeof Vue }))

/** The part itself. The page's own recovery answers a failed file with nothing at all: that is a failure too. */
async function fetched (load: Load): Promise<typeof Vue> {
  const found = (await load())?.default
  if (!found) throw new Error('A part of the page could not be loaded')
  return found
}

/** What is waited for: each with what Esc does. */
const waiting = new Set<() => void>()

function onKeyDown (event: KeyboardEvent): void {
  // The stop's key is never held (App.vue, onStopKey).
  if (keyboardEventToKeyboardShortcut(event) === 'Ctrl+Shift+E') return
  event.stopImmediatePropagation()
  const key = event.key.toLowerCase()
  // The browser's own commands, copy or reload, go on working; Enter and Ctrl K would do something to the page or leave it.
  if (!(event.ctrlKey || event.metaKey) || key === 'enter' || key === 'k') event.preventDefault()
  if (key === 'escape') for (const giveUp of [...waiting]) giveUp()
}

/** Firefox presses a button as Space is let go. Others still hear it: a key held for a move ends with this. */
function onKeyUp (event: KeyboardEvent): void {
  if (event.key === ' ') event.preventDefault()
}

/** Keeps every key from the page until the answer is called. */
export function holdKeys (giveUp: () => void): () => void {
  if (!waiting.size) {
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
  }
  waiting.add(giveUp)
  return () => {
    if (!waiting.delete(giveUp) || waiting.size) return
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
  }
}

/**
 * It could not be fetched, and that can be known at once, while the person still types what was meant for it. So plain keys
 * are dropped for another second; the press that asks again, Ctrl K, and the stop's key get through.
 */
function dropWhatIsStillTyped (): void {
  const drop = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey) return
    event.stopImmediatePropagation()
    event.preventDefault()
  }
  window.addEventListener('keydown', drop, true)
  setTimeout(() => window.removeEventListener('keydown', drop, true), STILL_TYPED_MS)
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
            if (release) onceItTakesKeys(settle)
            else settle()
            calls = []
          })
        }, () => {
          fetching = false
          if (calls.length) EventBus.$emit(NOT_LOADED, { type: 'warning', timeout: 5000 })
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
            if (this.release && !inline) onceItTakesKeys(() => this.settle())
            else this.settle()
          })
        }, () => {
          // Closed or given up meanwhile: nobody waits for it any more.
          if (!this.release) return
          EventBus.$emit(NOT_LOADED, { type: 'warning', timeout: 5000 })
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
