<template>
  <div
    v-if="hasAny"
    class="printer-tile-grid"
    :style="{ '--tile-gap': gap + 'px', '--tile-min': cardMin + 'px' }"
    :class="{ 'printer-tile-grid--phone': mobile }"
  >
    <!-- In the order of the rows (first fit), so Tab goes the way the eye does. -->
    <template v-for="block in blocks">
      <printers-section
        v-if="block.group"
        :key="block.id"
        :style="sectionStyles[block.id]"
        :count="groupTiles[block.group.id].length"
        :note="groupNote(block.group)"
        class="printers__group"
        :class="{ 'printers__section--drop': !isPick && dropTarget === block.group.id }"
        :data-tid="`group-${block.group.id}`"
        @dragover.native="onGroupDragOver(block.group, $event)"
        @dragleave.native="onGroupDragLeave"
        @drop.native="onGroupDrop(block.group, $event)"
      >
        <template #title>
          <input
            v-if="!isPick && renaming === block.group.id"
            ref="rename"
            class="printers__rename"
            :value="renameDraft"
            aria-label="Group name"
            @input="$emit('group-rename-input', $event)"
            @keydown.enter="$emit('group-rename-finish', block.group.id)"
            @keydown.esc="$emit('group-rename-cancel')"
            @blur="$emit('group-rename-finish', block.group.id)"
          >
          <h2
            v-else
            class="printers__group-name"
            :title="block.group.name"
          >
            {{ block.group.name }}
          </h2>
        </template>
        <template #actions>
          <v-menu
            v-if="!isPick && block.group.editable"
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
              <v-list-item @click="$emit('group-rename-start', block.group.id)">
                <v-list-item-title>Rename</v-list-item-title>
              </v-list-item>
              <v-list-item @click="$emit('group-remove', block.group.id)">
                <v-list-item-title class="error--text">
                  Remove group
                </v-list-item-title>
              </v-list-item>
            </v-list>
          </v-menu>
        </template>

        <home-list
          v-if="homeCardsOn && variant === 'row'"
          :tiles="groupTiles[block.group.id]"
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
              v-for="tile in groupTiles[block.group.id]"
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
            v-for="tile in homeCardsOn ? [] : groupTiles[block.group.id]"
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
            v-if="!isPick && (block.group.editable || block.group.id === 'ungrouped') && (dragging || !block.group.tiles.length)"
            class="drop-hint"
          >
            <frame-icon name="plus" />
            <span>{{ dropHint(block.group) }}</span>
          </div>
          <div
            v-if="ghostGroupId === block.id"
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
        v-else-if="block.id === 'ghost'"
        :key="block.id"
        class="ghost-block"
        :style="sectionStyles.ghost"
      >
        <!-- Beside printers it takes a heading's room, so it lines up with their cards. -->
        <div
          v-if="ghostSharesRow"
          class="ghost-block__head"
          aria-hidden="true"
        />
        <div :class="gridClass">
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
      </div>

      <!-- Found nearby, not yours yet: hidden when nothing is found. Those found while a menu is open stand at the end. -->
      <printers-section
        v-else-if="block.found"
        :key="block.id"
        :title="foundTitle(block.found, block.id === 'late')"
        :count="block.count"
        :style="sectionStyles[block.id]"
        :data-tid="block.id === 'late' ? 'found-late' : 'found'"
      >
        <template #actions>
          <span
            v-if="searching && (mobile || variant !== 'card' || foundShown.length > 1)"
            class="printers__looking"
            role="status"
            :title="scanNetwork ? `Looking on ${scanNetwork}` : undefined"
          >
            <v-progress-circular
              indeterminate
              size="11"
              width="2"
            />
            <!-- Short, so the heading stays on one line and moves nothing as the search ends (KAN-13648). -->
            Looking…
          </span>
        </template>
        <div
          v-if="homeCardsOn && variant === 'card' && block.found.cards.length"
          :class="gridClass"
        >
          <home-card
            v-for="tile in block.found.cards"
            :key="tile.key"
            v-bind="cardPropsFor(tile)"
            @action="$emit('card-action', tile, $event)"
          />
        </div>
        <div
          v-if="block.found.locked.length"
          class="printers__grid printers__grid--card"
        >
          <locked-printer-card
            v-for="tile in block.found.locked"
            :key="tile.key"
            :name="tile.name"
            :printer-key="tile.key"
            :printer-id="tile.entry.endpointId"
            :entry="tile.entry"
            :actions="foundActionsFor(tile)"
            @action="onFoundAction(tile, $event)"
            @sign-in="$emit('sign-in')"
          />
        </div>
        <found-list
          v-if="block.found.rows.length"
          :tiles="block.found.rows"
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
        v-else-if="block.id === 'other-printers'"
        :key="block.id"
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
        v-else-if="block.id === 'offline'"
        :key="block.id"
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
    </template>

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
import { listingText } from '@/services/muon-cloud/listing'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import type { AsyncComponent } from 'vue'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrintersPage, PrinterTile, TileGroup } from '@/services/printers-page/model'
import { layoutGroups } from '@/services/printers-page/group-layout'
import { matchesStatusFilter, type GridFilter } from '@/services/printers-page/grid'
import { placed } from '@/services/printers-page/places'
import { pickable, type PickIntent, type Pickability } from '@/services/printers-page/pick'
import PrintersSection from './PrintersSection.vue'
import PrinterTileCard from './PrinterTileCard.vue'
import FoundList from './FoundList.vue'
import OtherPrinters from './OtherPrinters.vue'
import OfflineList from './OfflineList.vue'

interface FoundParts { cards: PrinterTile[], locked: PrinterTile[], rows: PrinterTile[] }
interface Section { id: string, count: number, group?: TileGroup, last?: boolean, found?: FoundParts }

/**
 * The card's code, loaded apart. Once it has arrived the card is drawn in the same pass: Vue draws nothing for a
 * frame where a component still has to be resolved, which left a found printer's place empty and moved what follows.
 */
let homeCard: typeof import('./HomeCard.vue') | null = null
/** Said to every grid, whoever's load brought the code: a load that failed once can succeed later. */
const homeCardCode = Vue.observable({ here: false })
const loadHomeCard = () => import('./HomeCard.vue').then(loaded => {
  homeCard = loaded
  homeCardCode.here = true
  return loaded
})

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
    HomeCard: ((resolve, reject) => {
      if (homeCard) resolve(homeCard.default)
      else loadHomeCard().then(loaded => resolve(loaded.default), reject)
    }) as AsyncComponent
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
    return matchesStatusFilter(placed(tile), this.filter, this.finishingKeys ?? undefined, this.browserOnline)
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

  /** Until the card's code is here a found printer stays a row. */
  get homeCardReady (): boolean {
    return homeCardCode.here
  }

  /**
   * Fetched as soon as there is a grid that may draw these cards, so it is here when the home cards are switched on.
   * The slicer's picker never draws them.
   */
  @Watch('isPick', { immediate: true })
  onPickMode (pick: boolean) {
    if (!pick && !homeCard) loadHomeCard().catch(() => {})
  }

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

  /**
   * The sections of the page in their own order: the ones with printers, then the placeholders (a group with none,
   * the signed-out hint), which never come before a printer (Jack, 23 December).
   */
  get sections (): Section[] {
    const columns = this.columns
    const groups = this.shownGroups.map(group => ({ id: `group-${group.id}`, group, count: this.groupTiles[group.id].length + (this.ghostGroupId === `group-${group.id}` ? 1 : 0) }))
    const sections: Section[] = groups.filter(g => g.count)
    if (this.foundShown.length) sections.push({ id: 'found', count: this.foundShown.length, found: this.foundParts(this.foundShown, this.foundCards) })
    // Other brands always use a full-width list.
    if (this.otherShown.length) sections.push({ id: 'other-printers', count: columns })
    if (this.offlineShown.length) sections.push({ id: 'offline', count: this.homeCardsOn ? this.offlineShown.length : columns })
    sections.push(...groups.filter(g => !g.count).map(g => ({ ...g, last: true })))
    if (this.showGhostCard && !this.ghostGroupId) sections.push({ id: 'ghost', count: 1, last: true })
    return sections
  }

  /**
   * The group the hint is drawn in, as the next card after its last printer: only when nothing with printers follows
   * the groups. Otherwise it is a section of its own at the end.
   */
  get ghostGroupId (): string | null {
    if (!this.showGhostCard || this.foundShown.length || this.otherShown.length || this.offlineShown.length) return null
    const last = this.shownGroups.filter(g => this.groupTiles[g.id].length).pop()
    return last ? `group-${last.id}` : null
  }

  /** The sections in the order they are drawn. */
  get blocks () {
    const styles = this.sectionStyles
    const late = (this.page.late ?? []).filter(t => this.matches(t))
    const blocks = [...this.sections].sort((a, b) => (styles[a.id]?.order ?? 0) - (styles[b.id]?.order ?? 0))
    // Not one of the sections that share the rows between them: it would move those.
    if (late.length) blocks.push({ id: 'late', count: late.length, found: this.foundParts(late, late.filter(t => placed(t).entry.row?.action === 'open')) })
    return blocks
  }

  get columns (): number {
    return Math.max(1, Math.floor((this.gridWidth + this.gap) / (this.cardMin + this.gap)))
  }

  get rows () {
    if (this.isPick || this.variant !== 'card' || !this.gridWidth) return []
    return layoutGroups(this.sections, this.columns)
  }

  get ghostSharesRow (): boolean {
    return this.rows.some(row => row.length > 1 && row.some(g => g.id === 'ghost'))
  }

  get sectionStyles () {
    const styles: Record<string, { order: number, flexBasis: string }> = {}
    const rows = this.rows
    rows.forEach((row, order) => {
      for (const { id, width } of row) {
        // Round down so fractional pixels never push the final section onto another line.
        const basis = Math.floor((this.gridWidth + this.gap) * width - this.gap)
        styles[id] = { order: order - rows.length, flexBasis: `${basis}px` }
      }
    })
    return styles
  }

  get showGhostCard (): boolean {
    const printers = this.shownGroups.length + this.foundShown.length + this.otherShown.length + this.offlineShown.length
    return this.showGhost && !this.isPick && this.variant === 'card' && this.filter === 'all' && printers > 0
  }

  get foundShown (): PrinterTile[] {
    return this.page.found.filter(t => this.matches(t))
  }

  get homeCardsOn (): boolean {
    return this.homeGrid && !this.isPick
  }

  foundTitle ({ cards, locked, rows }: FoundParts, late: boolean) {
    if ([...cards, ...locked, ...rows].some(t => t.entry.beside && !t.entry.lan)) return listingText('unsaved')
    return late ? 'Just found nearby' : 'Nearby, not saved'
  }

  /** Found printers by how each is drawn. */
  foundParts (tiles: PrinterTile[], wanted: PrinterTile[]): FoundParts {
    const cards = this.homeCardReady ? wanted : []
    const locked = this.isPick ? [] : tiles.filter(tile => placed(tile).entry.beside?.access === 'locked')
    // Bluetooth setup and pairing still use the found list's actions and progress.
    const drawn = new Set([...locked, ...(this.homeCardsOn && this.variant === 'card' ? cards : [])].map(tile => tile.key))
    // The menu of a locked card or a row holds only its stop. Their buttons stand on them and set their height: they wait
    // with the place. A full card keeps its height, and its menu says what is known by now.
    return { cards, locked: locked.map(placed), rows: tiles.filter(tile => !drawn.has(tile.key)).map(placed) }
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
    // One card says its own state, and a note would wrap under the name: the card would sit lower than the ones
    // beside it.
    if (this.variant === 'card' && !this.mobile && this.groupTiles[g.id]?.length === 1) return ''
    let note = g.tiles.length ? g.summary : ''
    // One card is too narrow for the hint: it wrapped, and the card sat lower than its neighbours.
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

  // The room a section's heading takes (PrintersSection: a 32 px row and its 12 px gap).
  .ghost-block__head {
    height: 44px;
  }

  // On a phone, with no card beside it to match, it is a small card (KAN-12923).
  .printer-tile-grid--phone .ghost-card {
    aspect-ratio: auto;
    min-height: 0;
    padding: 16px;

    .ghost-card__icon { display: none; }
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

  // A heading is one line above cards, so the cards of one row start level: the note is cut short first, then a long name.
  .printer-tile-grid:not(.printer-tile-grid--phone) .printers__group ::v-deep > .psec__head {
    flex-wrap: nowrap;

    > .psec__note {
      flex: 0 1000 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .printer-tile-grid:not(.printer-tile-grid--phone) .printers__group-name {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    white-space: nowrap;
  }

  .foreign-warning {
    margin: 0;
    color: var(--m3d-warning);
  }
</style>
