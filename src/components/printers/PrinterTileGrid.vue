<template>
  <div
    v-if="hasAny"
    class="printer-tile-grid"
    :class="{ 'printer-tile-grid--phone': mobile }"
  >
    <printers-section
      v-for="(g, gIndex) in shownGroups"
      :key="g.id"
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

      <div :class="gridClass">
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
            stroke-width="1.2"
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
            class="ghost-card__sign-in"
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
          stroke-width="1.2"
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
          class="ghost-card__sign-in"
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
      title="Found on this network"
      :count="foundShown.length"
      data-tid="found"
    >
      <div
        v-if="homeCardsOn && foundCards.length"
        :class="gridClass"
      >
        <home-card
          v-for="tile in foundCards"
          :key="tile.key"
          v-bind="cardPropsFor(tile)"
          @action="$emit('card-action', tile, $event)"
        />
        <!-- Storyboard 2.14: while a scan runs, a dashed slot keeps listening after the found cards. -->
        <div
          v-if="searching"
          class="listening-slot"
          data-tid="listening-slot"
        >
          <frame-icon
            name="radar"
            style="width:40px;height:40px;color:var(--m3d-accent)"
          />
          <b>Listening for more printers…</b>
          <span>Printers that are off, or on another network, won’t answer here.</span>
        </div>
      </div>
      <found-list
        v-if="foundRows.length"
        :tiles="foundRows"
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
      data-tid="offline"
    >
      <div
        v-if="homeCardsOn"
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
import { needsYou, type PrintersPage, type PrinterTile, type TileGroup } from '@/services/printers-page/model'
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

  @Prop({ type: String, default: '' })
  readonly query!: string

  @Prop({ type: String, default: 'all' })
  readonly filter!: GridFilter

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

  /** What a search and status filter look at: status strip, then name, state, detail and group. */
  matches (tile: PrinterTile): boolean {
    if (!matchesStatusFilter(tile, this.filter)) return false
    const q = this.query.trim().toLowerCase()
    if (!q) return true
    const words = [tile.name, tile.label, tile.state, tile.detail, tile.groupName ?? '', tile.entry.host ?? '', needsYou(tile.state) ? 'needs you' : '']
    return words.join(' ').toLowerCase().includes(q)
  }

  /** Each group's printers matching the search, worked out once per change rather than on every render. */
  get groupTiles (): Record<string, PrinterTile[]> {
    const tiles: Record<string, PrinterTile[]> = {}
    for (const g of this.page.groups) tiles[g.id] = g.tiles.filter(t => this.matches(t))
    return tiles
  }

  get shownGroups (): TileGroup[] {
    return this.page.groups.filter(g => {
      if (this.groupTiles[g.id].length) return true
      if (this.isPick) return false
      if (this.query || this.filter !== 'all') return false
      // Yours stay (to rename, remove or drop into); "Not in a group" only while dragging.
      return g.editable || (g.id === 'ungrouped' && !!this.dragging)
    })
  }

  get canShowGhost (): boolean {
    return this.showGhost && !this.isPick && this.variant === 'card' && !this.query && this.filter === 'all'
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

  get foundRows (): PrinterTile[] {
    // Bluetooth setup and pairing still use the found list's actions and progress.
    if (!this.homeCardsOn) return this.foundShown
    const cards = new Set(this.foundCards.map(tile => tile.key))
    return this.foundShown.filter(tile => !cards.has(tile.key))
  }

  get otherShown (): PrinterTile[] {
    return this.page.other.filter(t => this.matches(t))
  }

  get offlineShown (): PrinterTile[] {
    return this.page.offline.filter(t => this.matches(t))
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
    flex-direction: column;
    gap: 28px;
    min-width: 0;
  }

  .printer-tile-grid--phone {
    gap: 22px;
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
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 16px;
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

  // Storyboard 2.1 `.pc.ghost`: last in the grid, stretching to the card row's
  // height so it is the same size as a printer card beside it. The 310 px floor
  // is a HomeCard's height (10 padding + 212 picture + 78 meta + 10 padding),
  // for when the ghost is alone on its row (phone, or wrapped past the row end).
  .ghost-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    align-self: stretch;
    gap: 10px;
    min-height: 310px;
    padding: 24px;
    border: 1px dashed var(--m3d-border-strong);
    border-radius: var(--m3d-radius-md);
    background: transparent;
    color: var(--m3d-text-muted);
    text-align: center;
  }

  .ghost-card__icon {
    width: 64px;
    height: 64px;
    color: var(--m3d-text-subtle);
  }

  .ghost-card__text {
    max-width: 200px;
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
  }

  // Storyboard 2.1 `.kl.ksmall`: Sign in as a text link, 12.5px/500 in an
  // 18px-high line. The element stays a real button (same handler, accessible
  // name, keyboard reachable); only the button styling goes.
  .ghost-card__sign-in {
    padding: 0;
    border: 0;
    background: none;
    color: var(--m3d-accent-text);
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 18px;
    cursor: pointer;

    &:focus-visible {
      outline: 3px solid var(--m3d-focus-ring);
      outline-offset: 2px;
    }
  }

  .printers__section--drop {
    box-shadow: 0 0 0 2px var(--m3d-accent), 0 0 0 10px var(--m3d-accent-soft);
  }

  // Storyboard bench heading (2.14/2.15c): 17px/600 in a 20px-high line.
  .printers__group-name {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    line-height: 20px;
    letter-spacing: -0.01em;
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
    font-size: 17px;
    font-weight: 600;
    line-height: 20px;
  }

  // Storyboard 2.14 `.v7a-skel`: a dashed card-sized slot, 340 px high.
  .listening-slot {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 340px;
    padding: 24px;
    border: 1.5px dashed var(--m3d-border-strong);
    border-radius: 22px;
    color: var(--m3d-text-muted);
    font-size: 13px;
    line-height: 18px;
    text-align: center;

    b {
      color: var(--m3d-text);
      font-weight: 600;
    }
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

  .foreign-warning {
    margin: 0;
    color: var(--m3d-warning);
  }
</style>
