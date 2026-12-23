<template>
  <div
    v-if="hasAny || hasUnfiltered"
    class="printer-tile-grid"
    :style="{ '--tile-gap': gap + 'px', '--tile-min': cardMin + 'px' }"
    :class="{ 'printer-tile-grid--phone': mobile }"
  >
    <printers-section
      v-for="(g, gIndex) in shownGroups"
      :key="g.id"
      :style="sectionStyles[`group-${g.id}`]"
      :count="groupTiles[g.id].length"
      :note="groupNote(g)"
      :class="{ 'printers__section--drop': !isPick && dropTarget === g.id }"
      :data-tid="`group-${g.id}`"
      @dragover.native="onGroupDragOver(g, $event)"
      @dragleave.native="onGroupDragLeave"
      @drop.native="onGroupDrop(g, $event)"
    >
      <template #title>
        <input
          v-if="!isPick && renaming === g.id"
          ref="rename"
          class="printers__rename"
          :value="renameDraft"
          aria-label="Group name"
          @input="$emit('group-rename-input', $event)"
          @keydown.enter="$emit('group-rename-finish', g.id)"
          @keydown.esc="$emit('group-rename-cancel')"
          @blur="$emit('group-rename-finish', g.id)"
        >
        <h2
          v-else
          class="printers__group-name"
        >
          {{ g.name }}
        </h2>
      </template>
      <template #actions>
        <v-menu
          v-if="!isPick && g.editable"
          left
          offset-y
        >
          <template #activator="{ on, attrs }">
            <button
              type="button"
              class="icon-btn"
              aria-label="Group options"
              v-bind="attrs"
              v-on="on"
            >
              <frame-icon name="more" />
            </button>
          </template>
          <v-list dense>
            <v-list-item @click="$emit('group-rename-start', g.id)">
              <v-list-item-title>Rename</v-list-item-title>
            </v-list-item>
            <v-list-item @click="$emit('group-remove', g.id)">
              <v-list-item-title class="error--text">
                Remove group
              </v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </template>

      <home-list
        v-if="homeCardsOn && variant === 'row'"
        :tiles="groupTiles[g.id]"
        :card-props-for="cardPropsFor"
        :actions-for="actionsFor"
        :can-drag="canGroup"
        @press="onTilePress"
        @press-end="onTilePressEnd"
        @drag-start="onTileDragStart"
        @drag-end="onTileDragEnd"
        @option="onOption"
        @card-action="onCardAction"
      />
      <div
        v-else
        :class="gridClass"
      >
        <template v-if="homeCardsOn">
          <home-card
            v-for="tile in groupTiles[g.id]"
            :key="tile.key"
            v-bind="cardPropsFor(tile)"
            :draggable="canGroup && !!tile.entry.cloud"
            @action="$emit('card-action', tile, $event)"
            @mousedown.native="onTilePress(tile)"
            @mouseup.native="onTilePressEnd"
            @dragstart.native="onTileDragStart(tile)"
            @dragend.native="onTileDragEnd"
          />
        </template>
        <printer-tile-card
          v-for="tile in homeCardsOn ? [] : groupTiles[g.id]"
          :key="tile.key"
          :tile="tile"
          :variant="variant"
          :stage-height="150"
          :actions="isPick ? [] : actionsFor(tile.entry)"
          :busy="openingKey === tile.key"
          :control-busy="controlBusy"
          :draggable="!isPick && canGroup && !!tile.entry.cloud"
          :selectable="isPick"
          :selected="isPick && isSelected(tile.key)"
          :disabled="isPick && !pickOf(tile).ok"
          :disabled-reason="isPick ? pickOf(tile).reason : null"
          :pick-action="isPick ? pickActionFor(tile) : null"
          :warning="isPick ? warningOf(tile) : null"
          @open="$emit('open', tile.entry)"
          @quick-action="$emit('quick-action', tile, $event)"
          @toggle="$emit('toggle', tile.key)"
          @action="$emit('action', tile.entry, $event)"
          @press="onTilePress(tile)"
          @press-end="onTilePressEnd"
          @dragstart="onTileDragStart(tile)"
          @dragend="onTileDragEnd"
        />
        <div
          v-if="!isPick && (g.editable || g.id === 'ungrouped') && (dragging || !g.tiles.length)"
          class="drop-hint"
        >
          <frame-icon name="plus" />
          <span>{{ dropHint(g) }}</span>
        </div>
        <div
          v-if="showGhostInGroup && gIndex === shownGroups.length - 1"
          class="ghost-card"
          data-tid="printer-ghost-card"
        >
          <svg
            class="ghost-card__icon"
            viewBox="0 0 64 64"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect
              x="8"
              y="10"
              width="48"
              height="44"
              rx="10"
              stroke-dasharray="4 4"
            />
            <path d="M14 18h36M32 18v8" />
            <circle
              cx="32"
              cy="38"
              r="8"
            />
          </svg>
          <p class="ghost-card__text">
            Printers on other networks appear when you sign in
          </p>
          <button
            type="button"
            class="btn btn--sm"
            data-tid="sign-in"
            @click="$emit('sign-in')"
          >
            Sign in
          </button>
        </div>
      </div>
    </printers-section>

    <div
      v-if="showGhostStandalone"
      :class="gridClass"
      :style="sectionStyles.ghost"
    >
      <div
        class="ghost-card"
        data-tid="printer-ghost-card"
      >
        <svg
          class="ghost-card__icon"
          viewBox="0 0 64 64"
          fill="none"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect
            x="8"
            y="10"
            width="48"
            height="44"
            rx="10"
            stroke-dasharray="4 4"
          />
          <path d="M14 18h36M32 18v8" />
          <circle
            cx="32"
            cy="38"
            r="8"
          />
        </svg>
        <p class="ghost-card__text">
          Printers on other networks appear when you sign in
        </p>
        <button
          type="button"
          class="btn btn--sm"
          data-tid="sign-in"
          @click="$emit('sign-in')"
        >
          Sign in
        </button>
      </div>
    </div>

    <!-- Found nearby, not yours yet: hidden when nothing is found. -->
    <printers-section
      v-if="foundShown.length"
      title="Nearby, not saved"
      :count="foundShown.length"
      :style="sectionStyles['found']"
      data-tid="found"
    >
      <template #actions>
        <span
          v-if="searching"
          class="printers__looking"
          role="status"
        >
          <v-progress-circular
            indeterminate
            size="11"
            width="2"
          />
          Looking{{ scanNetwork ? ` on ${scanNetwork}` : '' }}…
        </span>
      </template>
      <div
        v-if="homeCardsOn && variant === 'card' && foundCards.length"
        :class="gridClass"
      >
        <home-card
          v-for="tile in foundCards"
          :key="tile.key"
          v-bind="cardPropsFor(tile)"
          @action="$emit('card-action', tile, $event)"
        />
      </div>
      <div
        v-if="lockedTiles.length"
        class="printers__grid printers__grid--card"
      >
        <locked-printer-card
          v-for="tile in lockedTiles"
          :key="tile.key"
          :name="tile.name"
          :printer-key="tile.key"
          :printer-id="tile.entry.endpointId"
          :actions="foundActionsFor(tile)"
          @action="onFoundAction(tile, $event)"
          @sign-in="$emit('sign-in')"
        />
      </div>
      <found-list
        v-if="foundRows.length"
        :tiles="foundRows"
        :cards="homeCardsOn && variant === 'card'"
        :actions-for="foundActionsFor"
        :busy-key="openingKey"
        :steps-for="connectSteps"
        :mode="mode"
        :selected="selected"
        :intent="intent"
        :pickability-for="pickabilityFor"
        :warning-for="warningFor"
        @action="onFoundAction"
        @cancel="$emit('found-cancel', $event)"
        @toggle="$emit('toggle', $event)"
      />
    </printers-section>

    <printers-section
      v-if="otherShown.length"
      title="Other brands"
      :count="otherShown.length"
      note="Not M1s, saved in this browser only. They never go through Muon3D's servers."
      :style="sectionStyles['other-printers']"
      data-tid="other-printers"
    >
      <p
        v-if="mixedContentBlocked"
        class="foreign-warning"
      >
        {{ mixedContentNote }}
      </p>
      <other-printers
        :tiles="otherShown"
        :mode="mode"
        :selected="selected"
        :intent="intent"
        :pickability-for="pickabilityFor"
        :warning-for="warningFor"
        @open="$emit('open-foreign', $event)"
        @forget="$emit('forget-foreign', $event)"
        @toggle="$emit('toggle', $event)"
      />
    </printers-section>

    <!-- Offline is last and dimmed, with its reason. -->
    <printers-section
      v-if="offlineShown.length"
      title="Offline"
      :count="offlineShown.length"
      muted
      :style="sectionStyles['offline']"
      data-tid="offline"
    >
      <div
        v-if="homeCardsOn && variant === 'card'"
        :class="gridClass"
      >
        <home-card
          v-for="tile in offlineShown"
          :key="tile.key"
          v-bind="cardPropsFor(tile)"
          @action="$emit('card-action', tile, $event)"
        />
      </div>
      <offline-list
        v-else
        :tiles="offlineShown"
        :actions-for="offlineActionsFor"
        :mode="mode"
        @action="onOfflineAction"
      />
    </printers-section>

    <p
      v-if="mode === 'open'"
      class="find-link"
    >
      <button
        type="button"
        class="find-link__btn"
        data-tid="find-printer-link"
        @click="$emit('find-printer', $event.currentTarget)"
      >
        Don't see your printer?
      </button>
    </p>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrintersPage, PrinterTile, TileGroup } from '@/services/printers-page/model'
import { layoutGroups } from '@/services/printers-page/group-layout'
import { matchesStatusFilter, type GridFilter } from '@/services/printers-page/grid'
import { pickable, type PickIntent, type Pickability } from '@/services/printers-page/pick'
import PrintersSection from './PrintersSection.vue'
import PrinterTileCard from './PrinterTileCard.vue'
import FoundList from './FoundList.vue'
import OtherPrinters from './OtherPrinters.vue'
import OfflineList from './OfflineList.vue'

/**
 * The printer tiles area shared by Control's All printers page (`mode="open"`)
 * and the slicer's multi-printer picker (`mode="pick"`): groups, found nearby,
 * other brands and offline. Presentational — connection, access and layout logic
 * stay in the parent.
 */
@Component({
  components: {
    PrintersSection,
    PrinterTileCard,
    FoundList,
    OtherPrinters,
    OfflineList,
    LockedPrinterCard: () => import('@/components/share/LockedPrinterCard.vue'),
    HomeList: () => import('./HomeList.vue'),
    HomeCard: () => import('./HomeCard.vue')
  }
})
export default class PrinterTileGrid extends Vue {
  @Prop({ type: Object, required: true })
  readonly page!: PrintersPage

  @Prop({ type: String, default: 'open' })
  readonly mode!: 'open' | 'pick'

  @Prop({ type: Array, default: () => [] })
  readonly selected!: string[]

  @Prop({ type: String, default: 'print' })
  readonly intent!: PickIntent

  @Prop({ type: String, default: 'card' })
  readonly variant!: 'card' | 'row'

  @Prop({ type: String, default: 'all' })
  readonly filter!: GridFilter

  @Prop({ type: Boolean, default: true })
  readonly browserOnline!: boolean

  @Prop({ type: Object, default: null })
  readonly finishingKeys!: Set<string> | null

  @Prop({ type: Boolean, default: false })
  readonly showGhost!: boolean

  @Prop({ type: Boolean, default: false })
  readonly controlBusy!: boolean

  @Prop({ type: Boolean, default: false })
  readonly mobile!: boolean

  @Prop({ type: Function, default: () => [] })
  readonly actionsFor!: (entry: DirectoryEntry) => CardAction[]

  @Prop({ type: Function, default: () => [] })
  readonly foundActionsFor!: (tile: PrinterTile) => CardAction[]

  @Prop({ type: Function, default: () => [] })
  readonly offlineActionsFor!: (tile: PrinterTile) => CardAction[]

  @Prop({ type: Function, default: () => null })
  readonly connectSteps!: (tile: PrinterTile) => string | null

  @Prop({ type: String, default: null })
  readonly openingKey!: string | null

  @Prop({ type: Boolean, default: false })
  readonly canGroup!: boolean

  @Prop({ type: String, default: null })
  readonly dragging!: string | null

  @Prop({ type: String, default: null })
  readonly dropTarget!: string | null

  @Prop({ type: String, default: null })
  readonly renaming!: string | null

  @Prop({ type: String, default: '' })
  readonly renameDraft!: string

  @Prop({ type: Boolean, default: false })
  readonly searching!: boolean

  @Prop({ type: String, default: null })
  readonly scanNetwork!: string | null

  @Prop({ type: Boolean, default: false })
  readonly mixedContentBlocked!: boolean

  @Prop({ type: String, default: '' })
  readonly mixedContentNote!: string

  /** The found printers drawn as home cards (the page decides which; the rest stay found rows). */
  @Prop({ type: Array, default: () => [] })
  readonly foundCards!: PrinterTile[]

  /** v3 home cards instead of tile cards, found "open" rows and offline rows (Control's home only). */
  @Prop({ type: Boolean, default: false })
  readonly homeGrid!: boolean

  @Prop({ type: Function, default: () => null })
  readonly cardPropsFor!: (tile: PrinterTile) => Record<string, unknown> | null

  @Prop({ type: Function, default: null })
  readonly pickabilityFor!: ((tile: PrinterTile) => Pickability) | null

  @Prop({ type: Function, default: null })
  readonly warningFor!: ((tile: PrinterTile) => string | null) | null

  /** The tile the current press started on: a scroll between press and dragstart can retarget the native dragstart to a neighbour under the cursor. */
  pressedTile: PrinterTile | null = null

  onOption (entry: DirectoryEntry, action: string) {
    this.$emit('action', entry, action)
  }

  onCardAction (tile: PrinterTile, action: unknown) {
    this.$emit('card-action', tile, action)
  }

  get isPick (): boolean {
    return this.mode === 'pick'
  }

  get selectedSet (): Set<string> {
    return new Set(this.selected)
  }

  isSelected (key: string): boolean {
    return this.selectedSet.has(key)
  }

  pickOf (tile: PrinterTile): Pickability {
    return this.pickabilityFor ? this.pickabilityFor(tile) : pickable(tile, this.intent)
  }

  warningOf (tile: PrinterTile): string | null {
    return this.warningFor ? this.warningFor(tile) : null
  }

  pickActionFor (tile: PrinterTile): CardAction | null {
    if (tile.state === 'locked') {
      return this.actionsFor(tile.entry).find(a => a.id === 'ask') ?? null
    }
    if (tile.state === 'nearby') {
      return this.actionsFor(tile.entry).find(a => a.id === 'connect-bluetooth' || a.id === 'pair-bluetooth') ?? null
    }
    return null
  }

  matches (tile: PrinterTile): boolean {
    return matchesStatusFilter(tile, this.filter, this.finishingKeys ?? undefined, this.browserOnline)
  }

  /** Each group's printers matching the status filter, worked out once per change rather than on every render. */
  get groupTiles (): Record<string, PrinterTile[]> {
    const tiles: Record<string, PrinterTile[]> = {}
    for (const g of this.page.groups) tiles[g.id] = g.tiles.filter(t => this.matches(t))
    return tiles
  }

  get shownGroups (): TileGroup[] {
    return this.page.groups.filter(g => {
      if (this.groupTiles[g.id].length) return true
      if (this.isPick) return false
      if (this.filter !== 'all') return false
      // Yours stay (to rename, remove or drop into); "Not in a group" only while dragging.
      return g.editable || (g.id === 'ungrouped' && !!this.dragging)
    })
  }

  readonly cardMin = 260
  readonly gap = 16
  gridWidth = 0
  private observer: ResizeObserver | null = null
  private observedGrid: HTMLElement | null = null

  mounted () {
    this.observeGrid()
  }

  updated () {
    // The root is replaced by v-if, and the same element can switch to pick mode.
    this.observeGrid()
  }

  beforeDestroy () {
    this.observer?.disconnect()
    this.observedGrid = null
  }

  observeGrid () {
    const grid = !this.isPick && this.$el instanceof HTMLElement ? this.$el : null
    if (grid === this.observedGrid) return
    if (this.observedGrid) this.observer?.disconnect()
    this.observedGrid = grid
    this.gridWidth = grid?.clientWidth ?? 0
    if (!grid || typeof ResizeObserver === 'undefined') return
    this.observer ??= new ResizeObserver(([entry]) => {
      if (entry.target === this.observedGrid) this.gridWidth = entry.contentRect.width
    })
    this.observer.observe(grid)
  }

  get sectionStyles () {
    const styles: Record<string, { order: number, flexBasis: string }> = {}
    if (this.isPick || this.variant !== 'card' || !this.gridWidth) return styles
    const columns = Math.max(1, Math.floor((this.gridWidth + this.gap) / (this.cardMin + this.gap)))
    // The signed-out ghost card takes a place too: in the last group, or on its own when there is none.
    const sections = this.shownGroups.map((g, i) => ({ id: `group-${g.id}`, count: this.groupTiles[g.id].length + (this.showGhostInGroup && i === this.shownGroups.length - 1 ? 1 : 0) }))
    if (this.showGhostStandalone) sections.push({ id: 'ghost', count: 1 })
    if (this.foundShown.length) sections.push({ id: 'found', count: this.foundShown.length })
    // Other brands always use a full-width list.
    if (this.otherShown.length) sections.push({ id: 'other-printers', count: columns })
    if (this.offlineShown.length) sections.push({ id: 'offline', count: this.homeCardsOn ? this.offlineShown.length : columns })

    const rows = layoutGroups(sections, columns)
    rows.forEach((row, order) => {
      for (const { id, width } of row) {
        // Round down so fractional pixels never push the final section onto another line.
        const basis = Math.floor((this.gridWidth + this.gap) * width - this.gap)
        styles[id] = { order: order - rows.length, flexBasis: `${basis}px` }
      }
    })
    return styles
  }

  get canShowGhost (): boolean {
    return this.showGhost && !this.isPick && this.variant === 'card' && this.filter === 'all'
  }

  get showGhostInGroup (): boolean {
    return this.canShowGhost && this.shownGroups.length > 0
  }

  get showGhostStandalone (): boolean {
    return this.canShowGhost && this.shownGroups.length === 0 && (this.foundShown.length > 0 || this.otherShown.length > 0 || this.offlineShown.length > 0)
  }

  get foundShown (): PrinterTile[] {
    return this.page.found.filter(t => this.matches(t))
  }

  get homeCardsOn (): boolean {
    return this.homeGrid && !this.isPick
  }

  get lockedTiles () {
    return this.isPick ? [] : this.foundShown.filter(tile => tile.entry.beside?.access === 'locked')
  }

  get foundRows (): PrinterTile[] {
    // Bluetooth setup and pairing still use the found list's actions and progress.
    const cards = new Set(this.lockedTiles.map(tile => tile.key))
    if (this.homeCardsOn && this.variant === 'card') {
      for (const tile of this.foundCards) cards.add(tile.key)
    }
    return this.foundShown.filter(tile => !cards.has(tile.key))
  }

  get otherShown (): PrinterTile[] {
    return this.page.other.filter(t => this.matches(t))
  }

  get offlineShown (): PrinterTile[] {
    return this.page.offline.filter(t => this.matches(t))
  }

  /** Printers there are, whether or not the filter shows them: "Don't see your printer?" stays. */
  get hasUnfiltered (): boolean {
    const { groups, found, other, offline } = this.page
    return !this.isPick && !!(groups.some(g => g.tiles.length) || found.length || other.length || offline.length)
  }

  get hasAny (): boolean {
    return !!(this.shownGroups.length || this.foundShown.length || this.otherShown.length || this.offlineShown.length)
  }

  /** "1 printing · 2 ready", and for your own groups how to rearrange them. */
  groupNote (g: TileGroup): string {
    let note = g.tiles.length ? g.summary : ''
    if (!this.isPick && g.editable && !this.mobile) note = [note, 'drag printers in or out'].filter(Boolean).join(' · ')
    return note
  }

  dropHint (g: TileGroup): string {
    if (g.id === 'ungrouped') return 'Drop a printer here to take it out of its group'
    return g.tiles.length ? 'Drop a printer here' : 'Drag printers here'
  }

  get gridClass (): string {
    return `printers__grid printers__grid--${this.variant}`
  }

  @Watch('renaming', { immediate: true })
  onRenaming (id: string | null) {
    if (!id || this.isPick) return
    this.$nextTick(() => {
      const ref = this.$refs.rename
      const input = Array.isArray(ref) ? ref[0] : ref
      if (input instanceof HTMLInputElement) {
        input.focus()
        input.select()
      }
    })
  }

  onGroupDragOver (g: TileGroup, event: Event) {
    if (this.isPick) return
    event.preventDefault()
    this.$emit('drag-over', g)
  }

  onGroupDragLeave () {
    if (!this.isPick) this.$emit('drag-leave')
  }

  onGroupDrop (g: TileGroup, event: Event) {
    if (this.isPick) return
    event.preventDefault()
    this.$emit('drop', g)
  }

  onTilePress (tile: PrinterTile) {
    this.pressedTile = tile
  }

  onTilePressEnd () {
    this.pressedTile = null
  }

  onTileDragStart (tile: PrinterTile) {
    const dragged = this.pressedTile ?? tile
    this.pressedTile = null
    this.$emit('drag-start', dragged)
  }

  onTileDragEnd () {
    this.pressedTile = null
    this.$emit('drag-end')
  }

  onFoundAction (tile: PrinterTile, id: string) {
    this.$emit('found-action', tile, id)
  }

  onOfflineAction (tile: PrinterTile, id: string) {
    this.$emit('offline-action', tile, id)
  }
}
</script>

<style lang="scss" src="./printers-ui.scss"></style>

<style lang="scss" scoped>
  .printer-tile-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 28px var(--tile-gap);
    min-width: 0;

    > * { flex: 1 0 100%; }
  }

  .printer-tile-grid--phone {
    row-gap: 22px;
  }

  .find-link {
    margin: 0;
  }

  .find-link__btn {
    padding: 0;
    border: 0;
    background: none;
    color: var(--m3d-text-muted);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-decoration: underline;
    cursor: pointer;

    &:hover { color: var(--m3d-text); }
  }

  // Full-width auto-fill grid (V3-SPEC §1.6): 260 px minimum card width, 16 px gaps.

  .printers__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--tile-min)), 1fr));
    gap: var(--tile-gap);
    align-items: start;
  }

  .printers__grid--row {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    overflow: hidden;
    border-radius: 14px;
    background: var(--m3d-surface);

    > * + * {
      border-top: 1px solid var(--m3d-border);
    }
  }

  .ghost-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    aspect-ratio: 4 / 5;
    min-height: 320px;
    padding: 24px;
    border: 1.5px dashed var(--m3d-border-strong);
    border-radius: 14px;
    background: transparent;
    color: var(--m3d-text-muted);
    text-align: center;
  }

  .ghost-card__icon {
    width: 56px;
    height: 56px;
    color: var(--m3d-text-subtle);
  }

  .ghost-card__text {
    max-width: 210px;
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
  }

  .printers__section--drop {
    box-shadow: 0 0 0 2px var(--m3d-accent), 0 0 0 10px var(--m3d-accent-soft);
  }

  .printers__group-name {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .printer-tile-grid--phone .printers__group-name {
    font-size: 17px;
  }

  .printers__rename {
    min-width: 0;
    padding: 2px 8px;
    border: 0;
    border-radius: 8px;
    outline: 2px solid var(--m3d-accent);
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font: inherit;
    font-size: 20px;
    font-weight: 700;
  }

  .drop-hint {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 120px;
    padding: 24px;
    border: 1.5px dashed var(--m3d-border-strong);
    border-radius: 22px;
    color: var(--m3d-text-subtle);
    font-size: 14px;
    font-weight: 600;
    text-align: center;
  }

  .printers__grid--row .drop-hint {
    min-height: 60px;
    border: 0;
  }

  .printers__looking {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .foreign-warning {
    margin: 0;
    color: var(--m3d-warning);
  }
</style>
