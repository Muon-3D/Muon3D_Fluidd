/**
 * Parts of the shell that the first page does not show (KAN-13770): the command bar and the dialogs were read and
 * mounted before the list of printers could be drawn. They are one file of their own now (late-parts.ts), fetched as
 * soon as the shell is there, and nothing that asks for one is lost while it is on its way.
 *
 * Never use this for the emergency stop or for what brings a lost connection back: those are in the first file.
 */
import Vue, { type VNode } from 'vue'
import { EventBus } from '@/eventBus'

type Loaded = { default: typeof Vue }

/** One of the late parts, by its name. */
export const part = (name: keyof typeof import('./late-parts')) => (): Promise<Loaded> =>
  import('./late-parts').then(parts => ({ default: parts[name] as unknown as typeof Vue }))

/**
 * A part that others call through the app's bus (`events`), or by a key (`key` names the event a key stands for).
 * What is called before it has arrived is handed on when it has. If it could not be fetched, the next call asks again.
 */
export function calledFor (load: () => Promise<Loaded>, events: string[], key?: (event: KeyboardEvent, store: { state: any }) => string | null) {
  return Vue.extend({
    name: 'CalledFor',
    data: () => ({ part: null as typeof Vue | null }),
    created () {
      let calls: Array<[string, unknown[]]> = []
      let fetching = false
      const fetchPart = () => {
        if (fetching) return
        fetching = true
        load().then(({ default: part }) => {
          this.part = part
          // Drawn in the next tick; from then on it listens itself.
          this.$nextTick(() => {
            stop()
            for (const [event, args] of calls) EventBus.bus.$emit(event, ...args)
            calls = []
          })
        }, () => { fetching = false })
      }
      const heard = events.map(event => [event, (...args: unknown[]) => {
        calls.push([event, args])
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
      this.$once('hook:beforeDestroy', stop)
      fetchPart()
    },
    render (h): VNode {
      return this.part ? h(this.part) : h()
    }
  })
}
