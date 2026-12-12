<template>
  <div
    :key="contextKey"
    class="overview"
    :class="{ 'overview--edit': editing, 'overview--narrow': narrow }"
    data-tid="overview-page"
  >
    <div class="overview__head">
      <h1 class="overview__title">
        Overview
      </h1>
      <div class="overview__actions">
        <template v-if="editing">
          <button
            type="button"
            class="overview__btn"
            data-tid="widget-sheet-open"
            @click="openSheet"
          >
            Add widget
          </button>
          <button
            type="button"
            class="overview__btn"
            data-tid="edit-reset"
            @click="reset"
          >
            Reset layout
          </button>
          <button
            type="button"
            class="overview__btn overview__btn--primary"
            data-tid="edit-done"
            @click="done"
          >
            Done
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            class="overview__btn"
            @click="detailsOpen = true"
          >
            Details
          </button>
          <button
            type="button"
            class="overview__btn"
            data-tid="edit-open"
            @click="startEdit"
          >
            Edit
          </button>
        </template>
      </div>
    </div>

    <printer-details-dialog
      v-if="detailsOpen"
      :name="shownName"
      :suffix="printerSuffix"
      :model="printerModel"
      :status="statusText"
      :host="$store.state.printer.printer.info?.hostname"
      @close="detailsOpen = false"
    />

    <p
      v-if="editing"
      class="overview__hint"
      data-tid="edit-hint"
    >
      {{ narrow ? 'Drag the grip to move a widget, or the × to put it away. Add widget brings one back, at the size you pick.' : 'Drag the grip to move a widget and the corner to resize it; it snaps to a size the widget offers. Saved for you, on this printer.' }}
    </p>

    <p
      v-if="migrated && !editing"
      class="overview__notice"
      role="status"
      data-tid="layout-migrated"
    >
      <span>The Overview has a new layout: the temperatures, position and print mode in one row, a bigger trackpad and Quick commands across the bottom. Edit to rearrange it.</span>
      <button
        type="button"
        class="overview__btn"
        data-tid="layout-keep"
        @click="keepNew"
      >
        Keep this layout
      </button>
    </p>

    <machine-fault-bar />

    <plate-clear-bar />

    <div
      ref="grid"
      class="overview__grid"
      data-tid="overview-grid"
    >
      <div
        v-for="tile in tiles"
        :key="tile.id"
        :ref="`cell-${tile.id}`"
        class="overview__cell"
        :class="[`overview__cell--${tile.id}`, { 'overview__cell--moving': drag && drag.kind === 'move' && drag.id === tile.id, 'overview__cell--over': drag && drag.over === tile.id }]"
        :style="cellStyle(tile)"
        :data-cell="tile.id"
        :data-size="tile.sizeKey"
      >
        <!-- While editing, the tile is only a picture: nothing in it can be pressed or focused. -->
        <div
          class="overview__body"
          :inert="editing ? true : undefined"
          :aria-hidden="editing ? 'true' : undefined"
          data-tid="tile-body"
          @click.capture="stopWhileEditing"
          @dblclick.capture="stopWhileEditing"
          @mousedown.capture="stopWhileEditing"
          @pointerdown.capture="stopWhileEditing"
          @keydown.capture="stopWhileEditing"
          @keyup.capture="stopWhileEditing"
          @submit.capture="stopWhileEditing"
          @input.capture="stopWhileEditing"
          @change.capture="stopWhileEditing"
        >
          <component
            :is="tile.component"
            v-bind="tile.props"
            :size="tile.sizeKey"
          />
        </div>
        <template v-if="editing">
          <button
            type="button"
            class="overview__grip"
            :aria-label="gripLabel(tile)"
            data-tid="tile-grip"
            @pointerdown="startMove($event, tile.id)"
            @keydown="gripKey($event, tile.id)"
          >
            <i /><i /><i /><i /><i /><i />
          </button>
          <button
            type="button"
            class="overview__remove"
            :aria-label="`Hide ${tile.title}`"
            :title="`Hide ${tile.title}`"
            data-tid="tile-remove"
            @click="remove(tile.id)"
          >
            <span aria-hidden="true">×</span>
          </button>
          <span
            v-if="!narrow"
            class="overview__resize"
            data-tid="tile-resize"
            aria-hidden="true"
            @pointerdown="startResize($event, tile.id)"
          />
        </template>
      </div>
      <p
        v-if="!tiles.length"
        class="overview__empty"
        data-tid="overview-empty"
      >
        {{ editing ? 'No widgets on the page. Choose Add widget.' : 'Every widget is put away. Choose Edit to add some back.' }}
      </p>
    </div>

    <div
      v-if="sheet && editing"
      class="overview__sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Add widget"
      data-tid="widget-sheet"
      @keydown.esc="sheet = false"
      @click.self="sheet = false"
    >
      <div class="overview__sheet-card">
        <div class="overview__sheet-head">
          <b>Add widget</b>
          <button
            type="button"
            class="overview__btn"
            data-tid="widget-sheet-close"
            @click="sheet = false"
          >
            Close
          </button>
        </div>
        <input
          v-model="query"
          type="search"
          class="overview__search"
          placeholder="Search widgets"
          aria-label="Search widgets"
          data-tid="widget-search"
        >
        <div
          class="overview__cats"
          role="group"
          aria-label="Categories"
        >
          <button
            type="button"
            class="overview__chip"
            :class="{ 'overview__chip--on': !category }"
            :aria-pressed="!category ? 'true' : 'false'"
            data-tid="widget-cat-all"
            @click="category = null"
          >
            All
          </button>
          <button
            v-for="c in categories"
            :key="c"
            type="button"
            class="overview__chip"
            :class="{ 'overview__chip--on': category === c }"
            :aria-pressed="category === c ? 'true' : 'false'"
            :data-tid="`widget-cat-${c}`"
            @click="category = c"
          >
            {{ c }}
          </button>
        </div>
        <ul class="overview__cards">
          <li
            v-for="w in shownWidgets"
            :key="w.id"
            class="overview__card"
            :data-tid="`widget-card-${w.id}`"
          >
            <div class="overview__card-top">
              <b>{{ w.title }}</b>
              <span class="overview__card-cat">{{ w.category }}</span>
              <button
                v-if="isOn(w.id)"
                type="button"
                class="overview__pm"
                :aria-label="`Remove ${w.title} from Overview`"
                :data-tid="`widget-remove-${w.id}`"
                @click="remove(w.id)"
              >
                −
              </button>
              <button
                v-else
                type="button"
                class="overview__pm"
                :aria-label="`Add ${w.title} to Overview`"
                :data-tid="`widget-add-${w.id}`"
                @click="addWidget(w.id)"
              >
                +
              </button>
            </div>
            <p>{{ w.blurb }}</p>
            <div
              v-if="!isOn(w.id)"
              class="overview__card-act"
            >
              <span
                class="overview__sizes"
                role="group"
                :aria-label="`${w.title} size`"
              >
                <button
                  v-for="z in w.sizes"
                  :key="z.key"
                  type="button"
                  class="overview__size"
                  :class="{ 'overview__size--on': sizeFor(w) === z.key }"
                  :aria-pressed="sizeFor(w) === z.key ? 'true' : 'false'"
                  :title="`${z.span} columns, ${z.rows} ${z.rows === 1 ? 'row' : 'rows'}`"
                  :data-tid="`widget-size-${w.id}-${z.key}`"
                  @click="pick(w.id, z.key)"
                >{{ z.key }}</button>
              </span>
            </div>
          </li>
          <li
            v-if="!shownWidgets.length"
            class="overview__none"
            data-tid="widget-none"
          >
            No widget matches.
          </li>
        </ul>
      </div>
    </div>
    <p
      class="overview__sr"
      role="status"
      aria-live="polite"
      data-tid="edit-status"
    >
      {{ status }}
    </p>
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import { printerNameParts } from '@/util/printer-name'
import PrinterStatusMixin from '@/mixins/printer-status'
import DevGuardMixin from '@/mixins/dev-guard'
import { cloudState } from '@/services/muon-cloud/state'
import PlateClearBar from '@/components/ui/PlateClearBar.vue'
import MachineFaultBar from '@/components/ui/MachineFaultBar.vue'
import { overviewTiles, type OverviewTileDef } from '@/components/widgets/overview/registry'
import {
  addTile, defaultLayout, dropIndex, moveBy, moveTile, nudgeSize, removeTile, resizeTile, sizeKeyOf,
  type OverviewLayout, type PlacedTile, type Slot
} from '@/services/overview/layout'
import { reducedMotion, springCurve, springKeyframes } from '@/services/overview/spring'
import { searchWidgets, treatAsMuon, widgetCategories, widgetsFor, type WidgetCategory } from '@/services/overview/widgets'
import { layoutContext, savedLayouts, saveServerLayout } from '@/services/layout/layout-access'
import { loadLayout, saveLayout, staleLayout, type LayoutContext } from '@/services/overview/layout-store'

/** A tile as drawn: what the registry says it is, at the size the layout gives it. */
type DrawnTile = OverviewTileDef & PlacedTile & { sizeKey: string }

interface Drag { kind: 'move'; id: string; over: string | null; x: number; y: number }

const GRID_GAP = 16
/** The id of every spring this page starts, so a test (or devtools) can tell them from other animations. */
const SPRING = 'overview-spring'

/**
 * The printer's own page: the live 3D view, the print job, the filament,
 * then instrument tiles for the heaters, fans, speed, position and Z offset,
 * a jog pad, macros and the temperature graph. Each tile opens its full
 * controls in a popover, and keeps the Pro-level depth behind its three dots.
 * Which tiles there are is the list in widgets/overview/registry; where they
 * sit and how big they are is this person's saved layout (services/overview),
 * changed with Edit. While editing the tiles are inert: nothing is sent to the printer.
 */
@Component({
  components: {
    MachineFaultBar,
    PlateClearBar,
    PrinterDetailsDialog: () => import('@/components/printers/PrinterDetailsDialog.vue')
  }
})
export default class Overview extends Mixins(DevGuardMixin, PrinterStatusMixin) {
  layout: OverviewLayout = defaultLayout(overviewTiles)
  draft: OverviewLayout | null = null
  drag: Drag | null = null
  /** Below 1100 px (tablet and phone) tiles can be moved and hidden but not resized: sizes are the desktop grid. */
  narrow = false
  /** A layout saved before the I-542 row existed was set aside; the new default shows until it is kept or edited. */
  migrated = false
  status = ''
  private narrowQuery: MediaQueryList | null = null
  /** Where each tile was before the layout changed, so it can glide to where it is now. */
  private rects = new Map<string, DOMRect>()
  private shape = ''
  detailsOpen = false
  sheet = false
  query = ''
  category: WidgetCategory | null = null
  picked: Record<string, string> = {}
  readonly categories = widgetCategories
  private stopDrag: (() => void) | null = null

  get printerSuffix () {
    return printerNameParts(this.nameKnown ? this.displayName : this.$route.params.printer || '').suffix
  }

  get printerModel () {
    const id = cloudState.activePrinterId ?? this.$store.getters['config/getCurrentInstance']?.endpointId
    return cloudState.printers.find(printer => printer.id === id)?.model
  }

  /** The widgets this printer has: a Muon printer has Z offset only in developer mode. */
  get defs (): OverviewTileDef[] {
    return widgetsFor(overviewTiles, treatAsMuon(this.$store.getters['server/isMuonPrinter']) && this.devOnlyLocked)
  }

  get editing (): boolean { return this.draft !== null }

  /** A different printer or account starts every tile afresh, so nothing half-typed crosses over. */
  get contextKey (): string {
    return `${this.$store.state.config.apiUrl}|${cloudState.activePrinterId ?? ''}|${cloudState.account?.id ?? ''}|${this.$route?.params?.printer ?? ''}`
  }

  get context (): LayoutContext {
    return layoutContext(this.$store, this.$route, 'overview')
  }

  /** What this printer's settings hold, which fills in after the page opens. */
  get savedLayouts (): Record<string, unknown> | undefined {
    return savedLayouts(this.$store, 'overview')
  }

  get current (): OverviewLayout { return this.draft ?? this.layout }

  get tiles (): DrawnTile[] {
    return this.current.tiles.flatMap(p => {
      const def = this.defs.find(d => d.id === p.id)
      return def ? [{ ...def, ...p, sizeKey: sizeKeyOf(def, p) ?? def.size }] : []
    })
  }

  get shownWidgets (): OverviewTileDef[] { return searchWidgets(this.defs, this.query, this.category) as OverviewTileDef[] }

  isOn (id: string): boolean { return this.current.tiles.some(t => t.id === id) }

  sizeFor (w: OverviewTileDef): string { return this.picked[w.id] ?? w.size }

  pick (id: string, key: string) { this.$set(this.picked, id, key) }

  openSheet () { this.query = ''; this.category = null; this.picked = {}; this.sheet = true }

  /**
   * Springs each tile from where it was to where it is: moved, resized, added
   * or put away, and the others making room while one is dragged. Only
   * transforms are animated; each tile is measured once before and once after.
   */
  @Watch('current')
  glide () {
    // A new object with the same tiles is not a move: starting again from mid-spring would never let one settle.
    const shape = this.current.tiles.map(t => `${t.id}:${t.span}:${t.rows}`).join('|')
    if (shape === this.shape) return
    this.shape = shape
    // Only what someone does in Edit moves with a spring; the page loading or a saved layout arriving just draws.
    if (reducedMotion() || !this.editing) return
    // User watchers run before the re-render, so this is still the old layout (mid-spring if one is running).
    const before = new Map<string, DOMRect>()
    for (const t of this.current.tiles) {
      const el = this.cellEl(t.id)
      if (el) before.set(t.id, el.getBoundingClientRect())
    }
    for (const [id, rect] of this.rects) if (!before.has(id)) before.set(id, rect)
    this.$nextTick(() => {
      const curve = springCurve()
      const dragged = this.drag?.kind === 'move' ? this.drag.id : null
      const moves: Array<[HTMLElement, Keyframe[]]> = []
      for (const t of this.current.tiles) {
        const el = this.cellEl(t.id)
        const was = before.get(t.id)
        if (!el || !was || t.id === dragged || typeof el.animate !== 'function') continue
        el.getAnimations?.().forEach(a => a.cancel())
        const now = el.getBoundingClientRect()
        if (!now.width || !now.height) continue
        const from = { dx: was.left - now.left, dy: was.top - now.top, sx: was.width / now.width, sy: was.height / now.height }
        if (Math.abs(from.dx) < 1 && Math.abs(from.dy) < 1 && Math.abs(from.sx - 1) < 0.01 && Math.abs(from.sy - 1) < 0.01) continue
        moves.push([el, springKeyframes(from, curve)])
      }
      // Measure everything first, then start every spring, so the browser lays out once.
      for (const [el, frames] of moves) el.animate(frames, { id: SPRING, duration: curve.duration, easing: 'linear' })
      this.rects = before
    })
  }

  private cellEl (id: string): HTMLElement | undefined {
    return (this.$refs[`cell-${id}`] as HTMLElement[] | undefined)?.[0]
  }

  @Watch('contextKey')
  @Watch('savedLayouts')
  @Watch('defs')
  load () {
    if (this.editing) return
    this.layout = loadLayout(this.context, this.savedLayouts, localStorage, this.defs)
    this.migrated = staleLayout(this.context, this.savedLayouts, localStorage, this.defs)
  }

  created () {
    this.load()
    // Printer settings > Layout > Edit opens the page already editing.
    if (this.$route?.query?.edit && !this.editing) this.startEdit()
  }

  mounted () {
    if (typeof window.matchMedia === 'function') {
      this.narrowQuery = window.matchMedia('(max-width: 1099px)')
      this.narrow = this.narrowQuery.matches
      this.narrowQuery.addEventListener?.('change', this.onNarrow)
    }
  }

  beforeDestroy () {
    this.stopDrag?.()
    this.narrowQuery?.removeEventListener?.('change', this.onNarrow)
  }

  onNarrow (e: MediaQueryListEvent) { this.narrow = e.matches }

  cellStyle (tile: DrawnTile): Record<string, string> {
    // A tile left at its own width keeps its own tablet width; a resized one takes half or the whole row.
    const tablet = tile.span > 6 ? 12 : 6
    // On a phone the four top-row tiles (Hotend, Bed, Position, Print mode) take a full row each so all four are equal width without squeezing (KAN-9068); other small widgets sit two to a row.
    const phone = tile.span <= 3 && !['hotend', 'bed', 'position', 'mode'].includes(tile.id) ? 1 : 2
    return { '--span': String(tile.span), '--rows': String(tile.rows), '--tablet': String(tablet), '--phone': String(phone) }
  }

  titleOf (id: string): string { return this.defs.find(d => d.id === id)?.title ?? id }

  /* Edit mode */

  /** Writes the new default as this person's own, so the notice goes and the layout stays. */
  keepNew () {
    const record = saveLayout(this.context, this.layout, localStorage)
    saveServerLayout(this.$store, 'overview', this.context, record)
    this.migrated = false
  }

  startEdit () {
    this.draft = { tiles: this.layout.tiles.map(t => ({ ...t })), hidden: [...this.layout.hidden] }
    this.status = 'Editing the Overview.'
  }

  reset () {
    if (!this.draft) return
    this.draft = defaultLayout(this.defs)
    this.status = 'Every widget is back where it started. Choose Done to keep it.'
    this.sheet = false
  }

  done () {
    const draft = this.draft
    if (!draft) return
    this.stopDrag?.()
    this.sheet = false
    if (JSON.stringify(draft) !== JSON.stringify(this.layout)) {
      const record = saveLayout(this.context, draft, localStorage)
      saveServerLayout(this.$store, 'overview', this.context, record)
      this.layout = { tiles: record.tiles, hidden: record.hidden }
    }
    this.draft = null
    this.migrated = false
    this.status = 'Overview saved.'
  }

  /** Stops presses, typing and form changes from reaching a tile while the page is being edited. */
  stopWhileEditing (e: Event) {
    if (!this.editing) return
    e.stopPropagation()
    e.preventDefault()
  }

  remove (id: string) {
    if (!this.draft) return
    this.draft = removeTile(this.draft, id)
    this.status = `${this.titleOf(id)} put away.`
  }

  add (id: string, at?: number, sizeKey?: string) {
    if (!this.draft) return
    this.draft = addTile(this.draft, id, this.defs, at, sizeKey, 12)
    const t = this.draft.tiles.find(x => x.id === id)
    this.status = `${this.titleOf(id)} added${t ? `, ${t.span} columns wide and ${t.rows} ${t.rows === 1 ? 'row' : 'rows'} tall` : ''}.`
  }

  addWidget (id: string) {
    const def = this.defs.find(d => d.id === id)
    if (!def) return
    this.add(id, undefined, this.sizeFor(def))
  }

  gripLabel (tile: DrawnTile): string {
    const pos = this.current.tiles.findIndex(t => t.id === tile.id) + 1
    return `Move ${tile.title}, place ${pos} of ${this.current.tiles.length}. Arrow keys move it${this.narrow ? '' : ', Shift and arrow keys resize it'}.`
  }

  gripKey (e: KeyboardEvent, id: string) {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
    if (!this.draft || !keys.includes(e.key)) return
    e.preventDefault()
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp'
    if (e.shiftKey) {
      if (this.narrow) return
      const step = back ? -1 : 1
      const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
      this.draft = nudgeSize(this.draft, id, horizontal ? step : 0, horizontal ? 0 : step, this.defs)
      const t = this.draft.tiles.find(x => x.id === id)
      this.status = t ? `${this.titleOf(id)} is ${t.span} columns wide and ${t.rows} ${t.rows === 1 ? 'row' : 'rows'} tall.` : ''
    } else {
      this.draft = moveBy(this.draft, id, back ? -1 : 1)
      this.status = `${this.titleOf(id)} moved to place ${this.draft.tiles.findIndex(t => t.id === id) + 1} of ${this.draft.tiles.length}.`
    }
    this.$nextTick(() => (this.$refs[`cell-${id}`] as HTMLElement[] | undefined)?.[0]?.querySelector<HTMLElement>('[data-tid="tile-grip"]')?.focus())
  }

  /** Each tile's slot on screen, in layout order. Slots, not drawn boxes: a tile still springing is where it is going. */
  private slots (): Slot[] {
    const out: Slot[] = []
    for (const t of this.current.tiles) {
      const el = this.cellEl(t.id)
      const parent = el?.offsetParent as HTMLElement | null | undefined
      if (!el || !parent) continue
      const p = parent.getBoundingClientRect()
      out.push({ id: t.id, left: p.left + parent.clientLeft + el.offsetLeft, top: p.top + parent.clientTop + el.offsetTop, width: el.offsetWidth, height: el.offsetHeight })
    }
    return out
  }

  /** The tile whose slot is under the point. */
  private cellAt (x: number, y: number): string | null {
    return this.slots().find(s => x >= s.left && x < s.left + s.width && y >= s.top && y < s.top + s.height)?.id ?? null
  }

  /** Follows the pointer until it lifts, calling back with each move and the final position. */
  private track (e: PointerEvent, onMove: (e: PointerEvent) => void, onEnd: (e: PointerEvent, cancelled: boolean) => void) {
    this.stopDrag?.()
    const move = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) onMove(ev) }
    const end = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) { stop(); onEnd(ev, ev.type === 'pointercancel') } }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      this.stopDrag = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    this.stopDrag = () => { stop(); this.drag = null }
  }

  private edgeScroll (y: number) {
    if (typeof window.scrollBy !== 'function') return
    if (y < 70) window.scrollBy(0, -18)
    else if (y > window.innerHeight - 70) window.scrollBy(0, 18)
  }

  /**
   * Picks a tile up: it follows the pointer, and the others move out of the
   * way as it passes over them. On release it springs into the gap it made.
   */
  startMove (e: PointerEvent, id: string) {
    const el = this.cellEl(id)
    if (!this.draft || !el || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
    const start = this.draft
    const from = { x: e.clientX, y: e.clientY + window.scrollY, left: el.offsetLeft, top: el.offsetTop }
    let last: string | null = null
    let shift = { x: 0, y: 0 }
    // Where the tile is drawn: under the pointer, wherever its slot now is (offsets ignore transforms).
    const follow = (x: number, y: number) => {
      shift = { x: x - from.x - (el.offsetLeft - from.left), y: y + window.scrollY - from.y - (el.offsetTop - from.top) }
      el.style.transform = `translate(${shift.x}px, ${shift.y}px)`
    }
    this.drag = { kind: 'move', id, over: null, x: e.clientX, y: e.clientY }
    this.track(e, ev => {
      this.edgeScroll(ev.clientY)
      const over = this.cellAt(ev.clientX, ev.clientY)
      this.drag = { kind: 'move', id, over: over === id ? null : over, x: ev.clientX, y: ev.clientY }
      // A tile still springing past the pointer is the one just passed: ignore it until the pointer finds another.
      if (this.draft && over && over !== id && over !== last) {
        const to = this.draft.tiles.findIndex(t => t.id === over)
        if (to >= 0) this.draft = moveTile(this.draft, id, to)
        last = over
      } else if (this.draft && !over) {
        // On no tile: the empty end of a row, or past the last one. Any row takes it (KAN-1958).
        const to = dropIndex(this.slots(), id, ev.clientX, ev.clientY)
        const key = to === null ? null : `gap:${to}`
        if (to !== null && key !== last && to !== this.draft.tiles.findIndex(t => t.id === id)) this.draft = moveTile(this.draft, id, to)
        if (key) last = key
      }
      follow(ev.clientX, ev.clientY)
      this.$nextTick(() => { if (this.drag?.kind === 'move' && this.drag.id === id) follow(ev.clientX, ev.clientY) })
    }, (_ev, cancelled) => {
      if (cancelled) this.draft = start
      const at = this.draft?.tiles.findIndex(t => t.id === id) ?? -1
      if (!cancelled && this.draft && at !== start.tiles.findIndex(t => t.id === id)) this.status = `${this.titleOf(id)} moved to place ${at + 1} of ${this.draft.tiles.length}.`
      this.drag = null
      this.$nextTick(() => {
        const now = shift
        el.style.transform = ''
        if (reducedMotion() || typeof el.animate !== 'function' || (Math.abs(now.x) < 1 && Math.abs(now.y) < 1)) return
        el.animate(springKeyframes({ dx: now.x, dy: now.y, sx: 1, sy: 1 }), { id: SPRING, duration: springCurve().duration, easing: 'linear' })
      })
    })
  }

  /** Dragging the corner resizes in whole grid steps, then snaps to the nearest size the widget offers. */
  startResize (e: PointerEvent, id: string) {
    const grid = this.$refs.grid as HTMLElement | undefined
    const cell = (this.$refs[`cell-${id}`] as HTMLElement[] | undefined)?.[0]
    const from = this.draft?.tiles.find(t => t.id === id)
    if (!this.draft || !grid || !cell || !from || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
    const base = this.draft
    const column = (grid.getBoundingClientRect().width + GRID_GAP) / 12
    const row = (cell.offsetHeight + GRID_GAP) / from.rows
    this.track(e, ev => {
      if (!column || !row) return
      this.edgeScroll(ev.clientY)
      this.draft = resizeTile(base, id, from.span + Math.round((ev.clientX - e.clientX) / column), from.rows + Math.round((ev.clientY - e.clientY) / row), this.defs)
    }, () => {
      const t = this.draft?.tiles.find(x => x.id === id)
      if (t) this.status = `${this.titleOf(id)} is ${t.span} columns wide and ${t.rows} ${t.rows === 1 ? 'row' : 'rows'} tall.`
    })
  }
}
</script>

<style lang="scss" scoped>
.overview { display: flex; flex-direction: column; gap: 16px; color: var(--m3d-text); }
.overview__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; }
.overview__title { margin: 0; font-size: 20px; font-weight: 600; }
.overview__actions { display: flex; gap: 8px; }
.overview__btn {
  min-height: 40px; padding: 0 18px; border-radius: 999px; background: var(--m3d-fill); color: var(--m3d-text); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
  &:hover { background: var(--m3d-fill-2, var(--m3d-fill)); }
  &:focus-visible { outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent)); outline-offset: 2px; }
  &--primary { background: var(--m3d-accent); color: var(--m3d-on-accent, #00201e); &:hover { background: var(--m3d-accent); filter: brightness(1.06); } }
}

.overview__notice { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; margin: 0; padding: 12px 16px; border-radius: 18px; background: var(--m3d-accent-soft, var(--m3d-fill)); color: var(--m3d-text); font-size: 14px; }
.overview__hint { margin: 0; color: var(--m3d-text-muted); font-size: 13px; }
.overview__chip {
  min-height: 36px; padding: 0 14px; border-radius: 999px; background: var(--m3d-fill); color: var(--m3d-text); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer;
  &--on { background: var(--m3d-accent-soft, var(--m3d-fill)); color: var(--m3d-accent); }
  &:focus-visible { outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent)); outline-offset: 2px; }
}
.overview__sheet { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, 0.45); }
.overview__sheet-card { display: flex; flex-direction: column; gap: 12px; width: min(760px, 100%); max-height: 86vh; padding: 18px; border-radius: 26px; background: var(--m3d-surface); color: var(--m3d-text); box-shadow: var(--m3d-shadow-float), inset 0 0 0 1px var(--m3d-border-strong); overflow: hidden; }
.overview__sheet-head { display: flex; align-items: center; justify-content: space-between; b { font-size: 17px; font-weight: 600; } }
.overview__search { min-height: 40px; padding: 0 14px; border-radius: 12px; background: var(--m3d-fill); color: var(--m3d-text); font: inherit; font-size: 14px; }
.overview__cats { display: flex; flex-wrap: wrap; gap: 8px; }
.overview__cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; overflow-y: auto; }
.overview__card { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 18px; background: var(--m3d-fill); }
.overview__card p { margin: 0; color: var(--m3d-text-muted); font-size: 12.5px; }
.overview__card-top { display: flex; align-items: baseline; gap: 8px; b { font-size: 15px; font-weight: 600; } }
.overview__card-cat { color: var(--m3d-text-subtle); font-size: 12px; }
.overview__pm { display: grid; place-items: center; width: 32px; height: 32px; margin-left: auto; padding: 0; border: 0; border-radius: 999px; background: var(--m3d-fill-2); color: var(--m3d-text-muted); font: inherit; font-size: 20px; line-height: 1; cursor: pointer; }
.overview__pm:hover { color: var(--m3d-text); }
.overview__pm:focus-visible { outline: 2px solid var(--m3d-accent); outline-offset: 2px; }
.overview__card-act { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; }
.overview__sizes { display: inline-flex; gap: 4px; }
.overview__size {
  min-width: 36px; min-height: 36px; border-radius: 10px; background: var(--m3d-fill-2, var(--m3d-surface)); color: var(--m3d-text); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  &--on { background: var(--m3d-accent); color: var(--m3d-on-accent, #00201e); }
}
.overview__none { grid-column: 1 / -1; color: var(--m3d-text-muted); text-align: center; }
@media (max-width: 599px) {
  /* The tab bar sits above the page's layer, so the sheet stops above it rather than under it. */
  .overview__sheet { place-items: end center; padding: 0 0 calc(76px + env(safe-area-inset-bottom)); }
  .overview__sheet-card { width: 100%; max-height: calc(86vh - 76px); border-radius: 26px; }
  .overview__cards { grid-template-columns: minmax(0, 1fr); }
}

.overview__grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
.overview__cell { position: relative; display: flex; grid-column: span var(--span); grid-row: span var(--rows); min-width: 0; container-type: inline-size; container-name: overview-cell; }
/* Normally the wrapper takes no part in layout: the tile is the cell's only child, as it always was. */
.overview__body { display: contents; }
.overview__body > * { flex: 1 1 auto; min-width: 0; }
.overview__empty { grid-column: 1 / -1; margin: 0; padding: 24px; border-radius: 22px; background: var(--m3d-surface); color: var(--m3d-text-muted); text-align: center; }

/* Edit mode: the tile is a picture with handles on it. */
.overview--edit .overview__body { display: flex; flex: 1 1 auto; min-width: 0; pointer-events: none; user-select: none; }
.overview--edit .overview__body :deep(.tm) { visibility: hidden; }
.overview--edit .overview__body :deep(.ot__head) { padding-left: 30px; }
/* The 3D view's own corner pieces step aside for the grip and the remove button. */
.overview--edit .overview__body :deep(.ov-stage__badge) { left: 50px; }
.overview--edit .overview__body :deep(.st__seg) { right: 50px; }
.overview--edit .overview__cell::after {
  content: ''; position: absolute; inset: 0; z-index: 4; border-radius: 22px; pointer-events: none;
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--m3d-accent) 55%, transparent);
}
/* A box shadow, not a filter: a filter re-draws the whole tile (the 3D view too) on every pointer move. */
.overview__cell--moving { z-index: 6; pointer-events: none; border-radius: 22px; box-shadow: 0 14px 28px rgb(0 0 0 / 22%); }
.overview__cell--over::after { box-shadow: inset 0 0 0 3px var(--m3d-accent) !important; background: color-mix(in srgb, var(--m3d-accent) 10%, transparent); }
.overview__grip {
  position: absolute; top: 14px; left: 12px; z-index: 5; display: grid; grid-template-columns: repeat(2, 4px); gap: 3px; padding: 6px 5px; border-radius: 8px;
  background: var(--m3d-fill); cursor: grab; touch-action: none;
  i { width: 4px; height: 4px; border-radius: 50%; background: var(--m3d-text-muted); }
  &:hover, &:focus-visible { background: var(--m3d-accent-soft, var(--m3d-fill-2)); }
  &:focus-visible { outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent)); outline-offset: 2px; }
}
.overview__remove {
  position: absolute; top: 12px; right: 12px; z-index: 5; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%;
  background: var(--m3d-fill); color: var(--m3d-text); font-size: 20px; line-height: 1; cursor: pointer;
  &:hover { background: color-mix(in srgb, var(--m3d-danger) 18%, transparent); color: var(--m3d-danger); }
  &:focus-visible { outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent)); outline-offset: 2px; }
}
.overview__resize {
  position: absolute; right: 8px; bottom: 8px; z-index: 5; width: 22px; height: 22px; border-radius: 6px; cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 0 48%, var(--m3d-accent) 48% 56%, transparent 56% 66%, var(--m3d-accent) 66% 74%, transparent 74%);
}
.overview__sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }

@media (max-width: 1099px) {
  .overview__cell { grid-column: span var(--tablet); grid-row: auto; }
}
@media (max-width: 599px) {
  .overview__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .overview__cell { grid-column: span var(--phone); }
}
</style>
