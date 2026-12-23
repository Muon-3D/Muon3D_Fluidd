<template>
  <div
    v-if="shown"
    ref="dock"
    class="stop-dock"
    :class="{ 'stop-dock--top': top }"
    data-tid="stop-dock"
    role="group"
    aria-label="Emergency stops"
  >
    <div
      v-for="s in stops"
      :key="s.entry.key"
      class="stop-dock__item"
    >
      <span class="stop-dock__name">{{ s.label }}</span>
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
import { cardStops, listedStops, twinMark } from '@/services/control/card-stop'
import { stopState } from '@/services/control/emergency-stop'

/** What takes the whole page: every card is under its scrim. */
const MODAL = '.v-dialog--active, .sshare, .sacct, .lpp'
/** What lies over part of it: the dock comes only when a STOP is really under one. */
const PARTIAL = '.menuable__content__active, .m3-toast'
/** The dock stays this long after the last of them: a menu that closes on the pointer going down must not take the press with it. */
const LINGER_MS = 600
/** A menu is placed and grown after it first appears: looked at again then. */
const SETTLE_MS = 350

const onScreen = (el: HTMLElement) => el.getClientRects().length > 0

/**
 * KAN-12733: the emergency stop is never covered. While anything lies over the printers page, or the stop notice is up,
 * every listed printer's STOP is repeated at the bottom, above it all. Dialogs and panels end above it (the styles below).
 */
@Component({ components: { PrinterStop } })
export default class StopDock extends Vue {
  over = false
  observer: MutationObserver | null = null
  sizes: ResizeObserver | null = null
  linger: number | null = null

  get shown (): boolean {
    return cardStops.list.length > 0 && (this.over || stopState.phase !== 'idle')
  }

  get stops () {
    return listedStops().map(({ entry, name }) => {
      const mark = twinMark(entry, name)
      return { entry, name, label: mark ? `${name}, ${mark}` : name }
    })
  }

  mounted () {
    this.observer = new MutationObserver(this.look)
    this.observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] })
    this.look()
  }

  beforeDestroy () {
    this.observer?.disconnect()
    this.sizes?.disconnect()
    if (this.linger !== null) window.clearTimeout(this.linger)
    if (this.settle !== null) window.clearTimeout(this.settle)
    if (this.frame !== null) window.cancelAnimationFrame(this.frame)
    this.room(0)
  }

  settle: number | null = null
  frame: number | null = null
  top = false

  look () {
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
      this.linger = window.setTimeout(() => {
        this.linger = null
        this.over = false
      }, LINGER_MS)
    }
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

  /** At the bottom, unless a menu reaches there and there is room at the top: a menu is never moved. */
  place () {
    const dock = this.$refs.dock as HTMLElement | undefined
    if (!dock) return
    const height = dock.offsetHeight
    const menus = Array.from(document.querySelectorAll<HTMLElement>('.menuable__content__active')).filter(onScreen).map(m => m.getBoundingClientRect())
    const modal = !!document.querySelector(MODAL)
    const top = !modal && menus.some(m => m.bottom > window.innerHeight - height) && menus.every(m => m.top >= height)
    if (top !== this.top) this.top = top
    this.room(top ? 0 : height)
  }

  @Watch('shown')
  async onShown () {
    this.sizes?.disconnect()
    await this.$nextTick()
    const dock = this.$refs.dock as HTMLElement | undefined
    if (!dock) {
      this.top = false
      return this.room(0)
    }
    this.place()
    if (typeof ResizeObserver === 'undefined') return
    this.sizes = new ResizeObserver(() => this.place())
    this.sizes.observe(dock)
  }

  /** Tells the page how much of its bottom the dock has. */
  room (height: number) {
    const root = document.documentElement
    root.classList.toggle('has-stop-dock', height > 0)
    root.style.setProperty('--muon-stopdock', `${height}px`)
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
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 6px;
    max-height: 40vh;
    overflow-y: auto;
    padding: 8px 8px calc(env(safe-area-inset-bottom, 0px) + 8px);
    background: var(--m3d-raised, var(--m3d-surface));
    box-shadow: 0 0 0 1px var(--m3d-border-strong), var(--m3d-shadow-float);
    color: var(--m3d-text);
    // A modal dialog switches the pointer off around itself in places: never here.
    pointer-events: auto;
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

  .stop-dock__name {
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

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
