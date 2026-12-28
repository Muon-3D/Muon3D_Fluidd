<template>
  <m3-toast
    ref="toast"
    v-model="needRefresh"
    :style="place"
    data-tid="needs-refresh"
  >
    {{ $t(newVersion ? 'app.general.msg.needs_refresh' : 'app.general.msg.reload_waits') }}
    <template #action>
      <button
        type="button"
        class="cbtn cbtn--primary"
        data-tid="needs-refresh-reload"
        @click="updateServiceWorker"
      >
        {{ $t('app.general.btn.reload') }}
      </button>
    </template>
  </m3-toast>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import { consola } from 'consola'
import { EventBus } from '@/eventBus'
import M3Toast from '@/components/ui/M3Toast.vue'
import { activationState } from '@/services/muon-cloud/activate'
import { stopsOver } from '@/services/control/after-stops'
import { leavePageAfterStops, pageLoads, stopOrItsAnswer } from '@/services/control/leave-page'
import { clearPlaceFor } from '@/util/clear-place'
import { applyUpdateWhenIdle } from '@/util/service-worker-update'
import { watchForNewBuild } from '@/util/build-update'
import { appPainted } from '@/services/startup/idle'
import { serviceWorkerAllowed, serviceWorkerMustGo, unregisterServiceWorkers } from '@/util/service-worker-policy'

/** After a press the toast stays where it is, so that the next one lands where it was aimed. */
const HANDS_OFF_MS = 600

@Component({ components: { M3Toast } })
export default class RegisterServiceWorker extends Vue {
  updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null
  needRefresh = false
  /** Whether that is for a new version, or for a part of this one that could not be fetched. */
  newVersion = false
  gone = false
  stopWatching: () => void = () => {}

  /** Where the toast stands. A stop may be what it waits for: it covers neither that, nor its answer, nor Pause and Stop print. */
  place: Record<string, string> | null = null
  stopPlacing: () => void = () => {}

  @Watch('needRefresh', { immediate: true })
  async onToast (shown: boolean) {
    this.stopPlacing()
    this.place = null
    if (!shown) return
    // Never under a finger: once it stands, it moves only when none is down and the last one landed a while ago.
    let down = false
    let landed = -Infinity
    const onDown = () => { down = true; landed = Date.now() }
    const onUp = () => { down = false }
    let stack: HTMLElement | null = null
    let stands: number | null | undefined
    const put = () => {
      if (stands !== undefined && (down || Date.now() - landed < HANDS_OFF_MS)) return
      const el = (this.$refs.toast as Vue | undefined)?.$el
      if (!(el instanceof HTMLElement)) return
      const top = clearPlaceFor(el)
      stack = el.closest('.message-stack')
      if (stack) {
        // Keep the messages together. The stack limits the lift to the
        // visible space below the header, even when the keyboard opens.
        const lift = top === null ? 0 : Math.max(0, stack.getBoundingClientRect().bottom - el.offsetHeight - top)
        if (lift !== stands) stack.style.setProperty('--reload-lift', `${lift}px`)
        stands = lift
        return
      }
      if (top === stands) return
      stands = top
      this.place = top === null ? { visibility: 'hidden' } : { top: `${top}px`, bottom: 'auto' }
    }
    // The page scrolls, the stop's notice comes and goes, a print starts.
    const timer = window.setInterval(put, 300)
    const on = { capture: true, passive: true }
    window.addEventListener('scroll', put, on)
    window.addEventListener('resize', put)
    window.addEventListener('pointerdown', onDown, on)
    window.addEventListener('pointerup', onUp, on)
    window.addEventListener('pointercancel', onUp, on)
    this.stopPlacing = () => {
      stack?.style.removeProperty('--reload-lift')
      window.clearInterval(timer)
      window.removeEventListener('scroll', put, on)
      window.removeEventListener('resize', put)
      window.removeEventListener('pointerdown', onDown, on)
      window.removeEventListener('pointerup', onUp, on)
      window.removeEventListener('pointercancel', onUp, on)
      this.stopPlacing = () => {}
    }
    await this.$nextTick()
    put()
  }

  get loadsWaiting (): number {
    return pageLoads.waiting + pageLoads.missed
  }

  /** A stop's answer keeps the page (KAN-13866), and a part of it that could not be fetched stays missing: never in silence. */
  @Watch('loadsWaiting', { immediate: true })
  onLoadsWaiting (now: number, before = 0) {
    if (now > before) this.needRefresh = true
  }

  onOfflineReady () {
    consola.debug('[PWA] ready for offline work')
    EventBus.$emit(this.$tc('app.general.msg.offline_ready'), { timeout: 5000 })
  }

  /** A printer switch, and a stop with its answer (KAN-13866), live in this page: a new version waits for them. */
  busy (): boolean {
    return activationState.switching !== null || stopOrItsAnswer()
  }

  onNeedRefresh () {
    consola.debug('[PWA] needs refresh')
    // KAN-1279: apply the new worker unasked, unless a printer is mid-switch or
    // a stop is under way; then the toast stays up and the update lands after it.
    this.newVersion = true
    const { immediate } = applyUpdateWhenIdle(
      this.busy,
      () => this.activateNewWorker().then(() => leavePageAfterStops(() => window.location.reload()))
    )
    this.needRefresh = !immediate
  }

  onRegistered (registration?: ServiceWorkerRegistration) {
    consola.debug('[PWA] registered', registration)
    // I-159: look for a newer worker and a newer build on focus, when the tab
    // is shown and every few minutes; a stale tab no longer waits for a click.
    this.stopWatching()
    this.stopWatching = watchForNewBuild({
      running: import.meta.env.BUILD_COMMIT ?? '',
      update: () => registration ? registration.update() : Promise.resolve(),
      onNewer: () => this.onNewer()
    })
  }

  onNewer () {
    consola.debug('[PWA] a newer build is being served')
    this.newVersion = true
    const { immediate } = applyUpdateWhenIdle(
      this.busy,
      () => this.activateNewWorker().then(() => leavePageAfterStops(() => window.location.reload()))
    )
    this.needRefresh = !immediate
  }

  beforeDestroy () {
    this.gone = true
    this.stopPlacing()
    this.stopWatching()
  }

  onRegisterError (e: unknown) {
    consola.error('[PWA] registration error', e)
  }

  /** The toast's Reload: a person's own press waits only for a stop still being sent, which is seconds, not for its answer. */
  updateServiceWorker () {
    this.activateNewWorker().then(() => stopsOver(undefined, Infinity)).then(() => window.location.reload())
  }

  activateNewWorker (): Promise<void> {
    // The new worker skips waiting by itself (sw.ts), so there may be none to
    // activate: the reload is what loads the new build.
    const activated = this.updateSW ? this.updateSW(true) : Promise.resolve()
    return Promise.resolve(activated).catch(() => {})
  }

  async mounted () {
    // KAN-2198: a printer serves this page itself; no worker caches it.
    if (!serviceWorkerAllowed()) {
      if (serviceWorkerMustGo()) await unregisterServiceWorkers().catch(() => {})
      return
    }
    try {
      // KAN-5101: installing the worker downloads the whole offline set (the
      // viewer, the 3D model, every page). That is background work: it starts
      // only once the first page has painted and the browser is idle, never
      // while the first load is still fetching. /setup mounts without the app,
      // so the wait is capped.
      await Promise.race([appPainted(), new Promise(resolve => setTimeout(resolve, 8000))])
      await new Promise<void>(resolve => {
        const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback
        if (ric) ric(() => resolve(), { timeout: 4000 })
        else setTimeout(resolve, 1000)
      })
      if (this.gone) return
      const { registerSW } = await import('virtual:pwa-register')
      // It loads the page afresh by itself once a new worker has this tab, which is at once (sw.ts), whatever is under
      // way. When to load is decided above, so it never hears of it (KAN-13866). Before it registers: the first one wins.
      navigator.serviceWorker?.addEventListener('controllerchange', event => event.stopImmediatePropagation())

      this.updateSW = registerSW({
        immediate: true,
        onOfflineReady: this.onOfflineReady,
        onNeedRefresh: this.onNeedRefresh,
        onRegistered: this.onRegistered,
        onRegisterError: this.onRegisterError
      })
    } catch {
      consola.error('[PWA] disabled')
    }
  }
}
</script>
