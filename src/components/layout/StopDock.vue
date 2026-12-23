<template>
  <div
    v-if="shown"
    ref="dock"
    class="stop-dock"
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

/** Whatever can lie over a card: dialogs, menus, the hand-made panels and the toast. */
const OVER = '.v-dialog--active, .menuable__content__active, .sshare, .sacct, .lpp, .m3-toast'
/** The dock stays this long after the last of them: a menu that closes on the pointer going down must not take the press with it. */
const LINGER_MS = 600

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
    this.room(0)
  }

  look () {
    const open = Array.from(document.querySelectorAll<HTMLElement>(OVER)).some(el => el.getClientRects().length > 0)
    if (open) {
      if (this.linger !== null) window.clearTimeout(this.linger)
      this.linger = null
      this.over = true
    } else if (this.over && this.linger === null) {
      this.linger = window.setTimeout(() => {
        this.linger = null
        this.over = false
      }, LINGER_MS)
    }
    this.liftMenus()
  }

  /** A menu was placed before the dock was there: one that runs under it moves up, so its last items stay in reach. */
  liftMenus () {
    const dock = this.$refs.dock as HTMLElement | undefined
    const floor = window.innerHeight - (dock?.offsetHeight ?? 0) - 8
    for (const menu of Array.from(document.querySelectorAll<HTMLElement>('.menuable__content__active'))) {
      const lifted = Number(menu.dataset.dockLift ?? 0)
      const box = menu.getBoundingClientRect()
      if (!box.height) continue
      const lift = Math.round(Math.max(0, Math.min(box.bottom + lifted - floor, box.top + lifted - 8)))
      if (Math.abs(lift - lifted) < 2) continue
      menu.dataset.dockLift = String(lift)
      menu.style.marginTop = lift ? `-${lift}px` : ''
    }
  }

  @Watch('shown')
  async onShown () {
    this.sizes?.disconnect()
    await this.$nextTick()
    const dock = this.$refs.dock as HTMLElement | undefined
    if (!dock) return this.room(0)
    this.room(dock.offsetHeight)
    this.liftMenus()
    if (typeof ResizeObserver === 'undefined') return
    this.sizes = new ResizeObserver(() => this.room(dock.offsetHeight))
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
    .menuable__content__active { max-height: calc(100vh - var(--muon-stopdock) - 16px) !important; overflow-y: auto; }
    .v-dialog--fullscreen { height: calc(100% - var(--muon-stopdock)); max-height: calc(100% - var(--muon-stopdock)); }
    .sshare, .sacct, .lpp { bottom: var(--muon-stopdock) !important; }
    .muon-content { padding-bottom: var(--muon-stopdock); }
    .m3-toast { margin-bottom: var(--muon-stopdock); }
    div.stop-notice { top: auto; bottom: calc(var(--muon-stopdock) + 8px); }
  }
</style>
