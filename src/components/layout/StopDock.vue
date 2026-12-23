<template>
  <div
    v-if="shown"
    ref="dock"
    class="stop-dock"
    :class="{ 'stop-dock--top': top, 'stop-dock--arming': arming }"
    data-tid="stop-dock"
    role="group"
    aria-label="Emergency stops"
    @pointerdown="hold(['pointerup', 'pointercancel'])"
    @keydown.space="hold(['keyup'])"
  >
    <div
      v-for="s in stops"
      :key="s.entry.key"
      class="stop-dock__item"
    >
      <span class="stop-dock__who">
        <!-- The whole name, with the digits a card shows apart. -->
        <span class="stop-dock__name">{{ s.entry.name || s.name }}</span>
        <span
          v-if="s.mark"
          class="stop-dock__mark"
        >{{ s.mark }}</span>
      </span>
      <printer-stop
        docked
        :entry="s.entry"
        :name="s.name"
        :printer-key="`dock-${s.entry.key}`"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import PrinterStop from '@/components/printers/PrinterStop.vue'
import { cardStopKey, cardStops, dockOrder, listedStops, twinMark } from '@/services/control/card-stop'
import { stopState } from '@/services/control/emergency-stop'

/** What takes the whole page: every card is under its scrim. */
const MODAL = '.v-dialog--active, .sshare, .sacct, .lpp'
/** What lies over part of it: the dock comes only when a STOP is really under one. */
const PARTIAL = '.menuable__content__active, .m3-toast, .stop-notice'
/** The dock stays this long after the last of them: a menu that closes on the pointer going down must not take the press with it. */
const LINGER_MS = 600
/** Just appeared or moved, the dock takes no press: the second of a double press goes to what was there before. */
const ARM_MS = 400
/** A menu is placed and grown after it first appears: looked at again then. */
const SETTLE_MS = 350

const onScreen = (el: HTMLElement) => el.getClientRects().length > 0

/**
 * KAN-12733: the emergency stop is never covered. While a dialog or panel is open, or a menu, toast or the stop notice
 * lies over a STOP, every listed printer's STOP is repeated at the bottom, above it all. Dialogs and panels end above it
 * (the styles below).
 */
@Component({ components: { PrinterStop } })
export default class StopDock extends Vue {
  over = false
  observer: MutationObserver | null = null
  sizes: ResizeObserver | null = null
  linger: number | null = null

  get shown (): boolean {
    return cardStops.list.length > 0 && this.over
  }

  arming = false
  armTimer: number | null = null
  /** The order on show, kept while the dock is open. */
  order: string[] = []

  get stops () {
    const by = new Map(listedStops().map(s => [cardStopKey(s.entry), s]))
    return dockOrder([...by.values()], this.order).map(key => {
      const { entry, name } = by.get(key)!
      return { entry, name, mark: twinMark(entry, name) }
    })
  }

  @Watch('stops')
  onStops () {
    const order = this.shown ? this.stops.map(s => cardStopKey(s.entry)) : []
    // Only when it differs: the list is read from this order.
    if (order.join() !== this.order.join()) this.order = order
  }

  arm () {
    this.arming = true
    if (this.armTimer !== null) window.clearTimeout(this.armTimer)
    this.armTimer = window.setTimeout(() => { this.arming = false }, ARM_MS)
  }

  @Watch('top')
  onMoved () {
    this.arm()
  }

  @Watch('stopPhase')
  onPhase () {
    this.look()
  }

  get stopPhase () {
    return stopState.phase
  }

  mounted () {
    this.observer = new MutationObserver(this.look)
    this.observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] })
    // A scroll can carry a STOP under the notice.
    window.addEventListener('scroll', this.look, { capture: true, passive: true })
    window.addEventListener('resize', this.look)
    this.look()
  }

  beforeDestroy () {
    this.observer?.disconnect()
    this.sizes?.disconnect()
    window.removeEventListener('scroll', this.look, { capture: true })
    window.removeEventListener('resize', this.look)
    if (this.armTimer !== null) window.clearTimeout(this.armTimer)
    if (this.linger !== null) window.clearTimeout(this.linger)
    if (this.settle !== null) window.clearTimeout(this.settle)
    if (this.frame !== null) window.cancelAnimationFrame(this.frame)
    this.room(0)
  }

  settle: number | null = null
  frame: number | null = null
  top = false

  look () {
    // A page with no card STOP has nothing to cover: nothing is read there.
    if (!cardStops.list.length && !this.over) return
    // Read after the next paint: measuring as a menu appears would change how its opening animation runs.
    if (this.frame === null) this.frame = window.requestAnimationFrame(() => { this.frame = window.requestAnimationFrame(() => { this.frame = null; this.decide() }) })
    if (this.settle !== null) window.clearTimeout(this.settle)
    this.settle = window.setTimeout(this.decide, SETTLE_MS)
  }

  decide () {
    const open = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(onScreen)
    const partial = open(PARTIAL)
    // Once there it stays while anything is open: it must not come and go under the pointer.
    const wanted = open(MODAL).length > 0 || (partial.length > 0 && (this.over || this.covered(partial)))
    if (wanted) {
      if (this.linger !== null) window.clearTimeout(this.linger)
      this.linger = null
      this.over = true
      this.place()
    } else if (this.over && this.linger === null) {
      this.closeLater()
    }
  }

  closeLater () {
    this.linger = window.setTimeout(() => {
      this.linger = null
      // Never from under a finger: the press must land.
      if (this.pressed) this.closeLater()
      else this.over = false
    }, LINGER_MS)
  }

  /** A STOP in the dock is down, until the pointer or the key comes up. */
  pressed = false

  /** Down until what brought it down comes up: a finger's press is not ended by some key. */
  hold (ends: string[]) {
    this.pressed = true
    for (const type of ends) window.addEventListener(type, this.release, { once: true, capture: true })
  }

  release () {
    // After the click that the release makes.
    window.setTimeout(() => { this.pressed = false })
  }

  /** Whether a card's STOP in view has one of these over its centre. */
  covered (overlays: HTMLElement[]): boolean {
    return Array.from(document.querySelectorAll<HTMLElement>('.pstop')).some(stop => {
      if (stop.closest('.stop-dock') || !onScreen(stop)) return false
      const box = stop.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return !!hit && overlays.some(o => o.contains(hit))
    })
  }

  /**
   * At the bottom, unless a menu reaches there and there is room at the top: a menu is never moved. Once at the top it
   * stays until it closes or a dialog opens: the press that closes the menu must not send it back under the next one.
   */
  place () {
    const dock = this.$refs.dock as HTMLElement | undefined
    if (!dock) return
    const height = dock.offsetHeight
    const menus = Array.from(document.querySelectorAll<HTMLElement>('.menuable__content__active')).filter(onScreen).map(m => m.getBoundingClientRect())
    const modal = !!document.querySelector(MODAL)
    const top = !modal && (this.top || (menus.some(m => m.bottom > window.innerHeight - height) && menus.every(m => m.top >= height)))
    if (top !== this.top) this.top = top
    this.room(top ? 0 : height, top ? height : 0)
  }

  height = 0
  count = 0

  @Watch('shown')
  async onShown () {
    this.height = 0
    if (this.shown) this.arm()
    this.sizes?.disconnect()
    await this.$nextTick()
    const dock = this.$refs.dock as HTMLElement | undefined
    if (!dock) {
      this.top = false
      this.order = []
      return this.room(0)
    }
    this.onStops()
    this.place()
    if (typeof ResizeObserver === 'undefined') return
    this.height = dock.offsetHeight
    this.count = this.stops.length
    this.sizes = new ResizeObserver(() => {
      // Its STOPs move only when printers come or go; a height that changes for anything else does not switch it off.
      if (this.height !== dock.offsetHeight && this.count !== this.stops.length) this.arm()
      this.height = dock.offsetHeight
      this.count = this.stops.length
      this.place()
    })
    this.sizes.observe(dock)
  }

  /** Tells the page how much of its bottom, or top, the dock has. */
  room (bottom: number, top = 0) {
    const root = document.documentElement
    root.classList.toggle('has-stop-dock', bottom > 0)
    root.classList.toggle('has-stop-dock-top', top > 0)
    root.style.setProperty('--muon-stopdock', `${bottom}px`)
    root.style.setProperty('--muon-stopdock-top', `${top}px`)
  }
}
</script>

<style lang="scss">
  .stop-dock {
    position: fixed;
    z-index: 10001;
    right: 0;
    bottom: 0;
    left: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 6px;
    max-height: 40vh;
    overflow-y: auto;
    padding: 8px 8px calc(env(safe-area-inset-bottom, 0px) + 8px);
    background: var(--m3d-raised, var(--m3d-surface));
    box-shadow: 0 0 0 1px var(--m3d-border-strong), var(--m3d-shadow-float);
    color: var(--m3d-text);
    // A modal dialog switches the pointer off around itself in places: never here.
    pointer-events: auto;

    &.stop-dock--arming { pointer-events: none; }
  }

  .stop-dock--top {
    top: 0;
    bottom: auto;
    padding-top: calc(env(safe-area-inset-top, 0px) + 8px);
  }

  .stop-dock__item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .stop-dock__who {
    display: flex;
    flex-direction: column;
    min-width: 0;
    font-size: 13px;
    line-height: 1.25;
  }

  .stop-dock__name {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow-wrap: anywhere;
  }

  // What tells twins apart is never cut.
  .stop-dock__mark {
    color: var(--m3d-text-muted);
    overflow-wrap: anywhere;
  }

  // "Stopped" and "NOT confirmed" sit under the button, not beside it where they would take the name's room.
  .stop-dock .pstop-wrap {
    flex-direction: column;
    gap: 2px;
  }

  // The notice never goes under a dock at the top.
  .has-stop-dock-top div.stop-notice { top: calc(var(--muon-stopdock-top) + 8px); }

  // Dialogs and panels end above the dock, so their buttons stay in reach.
  .has-stop-dock {
    .v-dialog__content { height: calc(100% - var(--muon-stopdock)); }
    .v-dialog { max-height: calc(100% - 24px); }
    .v-dialog--fullscreen { height: calc(100% - var(--muon-stopdock)); max-height: calc(100% - var(--muon-stopdock)); }
    .sshare, .sacct, .lpp { bottom: var(--muon-stopdock) !important; }
    .muon-content { padding-bottom: var(--muon-stopdock); }
    .m3-toast { margin-bottom: var(--muon-stopdock); }
    div.stop-notice { top: auto; bottom: calc(var(--muon-stopdock) + 8px); }
  }
</style>
