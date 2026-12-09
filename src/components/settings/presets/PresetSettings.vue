<template>
  <section
    id="presets"
    class="mats"
    data-tid="materials-settings"
  >
    <header class="mats__head">
      <h2 class="mats__title">
        Materials
      </h2>
    </header>

    <div
      class="m3-set mats__group"
      data-tid="materials-printer"
    >
      <h3 class="mats__group-title">
        On {{ printerLabel }}
      </h3>
      <preset-rows
        v-bind="rowProps"
        :rows="rowsOf(onPrinterPresets)"
        v-on="rowEvents"
      />
      <p
        v-if="!onPrinterPresets.length"
        class="mats__note"
      >
        None.
      </p>
    </div>

    <div
      class="m3-set mats__library"
      data-tid="material-library"
    >
      <div class="mats__libhead">
        <h3 class="mats__group-title">
          Material library
        </h3>
        <button
          type="button"
          class="cbtn cbtn--sm"
          data-tid="material-make-own"
          @click="makeOwn(null)"
        >
          <frame-icon
            name="plus"
            small
          />
          Make my own
        </button>
      </div>
      <div
        class="mats__tabs"
        role="tablist"
        aria-label="Material library"
        @keydown.left.prevent="moveTab"
        @keydown.right.prevent="moveTab"
        @keydown.home.prevent="moveTab"
        @keydown.end.prevent="moveTab"
      >
        <button
          id="mats-tab-library"
          type="button"
          role="tab"
          class="mats__tab"
          :aria-controls="tab === 'library' ? 'mats-panel-library' : undefined"
          :aria-selected="tab === 'library' ? 'true' : 'false'"
          :tabindex="tab === 'library' ? 0 : -1"
          data-tid="library-tab-library"
          @click="setTab('library')"
        >
          Library
        </button>
        <button
          id="mats-tab-yours"
          type="button"
          role="tab"
          class="mats__tab"
          :aria-controls="tab === 'yours' ? 'presets-yours' : undefined"
          :aria-label="`Your presets, ${ownPresets.length}`"
          :aria-selected="tab === 'yours' ? 'true' : 'false'"
          :tabindex="tab === 'yours' ? 0 : -1"
          data-tid="library-tab-yours"
          @click="setTab('yours')"
        >
          Your presets <span class="mats__count">{{ ownPresets.length }}</span>
        </button>
      </div>
      <div
        v-if="tab === 'yours'"
        id="presets-yours"
        role="tabpanel"
        aria-labelledby="mats-tab-yours"
        data-tid="materials-yours"
      >
        <preset-rows
          v-bind="rowProps"
          :rows="rowsOf(ownPresets)"
          v-on="rowEvents"
        />
        <p
          v-if="!ownPresets.length"
          class="mats__note"
        >
          None yet. "Make my own" above, or change one of the materials on the printer.
        </p>
      </div>
      <div
        v-else
        id="mats-panel-library"
        role="tabpanel"
        aria-labelledby="mats-tab-library"
      >
        <library-offline
          v-if="libraryState === 'offline'"
          @retry="loadLibrary"
        />
        <p
          v-else-if="libraryState === 'loading'"
          class="mats__note"
          role="status"
        >
          Loading the material library…
        </p>
        <div
          v-else
          class="mats__lib"
          :class="{ 'mats__lib--phone': isMobileViewport }"
        >
          <div
            class="mats__brands"
            role="group"
            aria-label="Brands"
          >
            <button
              type="button"
              class="mats__brand"
              :aria-pressed="brand === null ? 'true' : 'false'"
              data-tid="library-brand-all"
              @click="brand = null"
            >
              <span>All brands</span><span class="mats__count">{{ libraryEntries.length }}</span>
            </button>
            <button
              v-for="b in brands"
              :key="b.brand"
              type="button"
              class="mats__brand"
              :aria-pressed="brand === b.brand ? 'true' : 'false'"
              :data-tid="`library-brand-${b.brand}`"
              @click="brand = b.brand"
            >
              <span>{{ b.brand }}</span><span class="mats__count">{{ b.count }}</span>
            </button>
          </div>
          <div class="mats__results">
            <input
              v-model="libraryQuery"
              type="search"
              class="mats__search"
              aria-label="Search the library"
              placeholder="Search the library"
              data-tid="library-search"
            >
            <div
              class="mats__chips"
              role="group"
              aria-label="Type"
            >
              <button
                v-for="c in chips"
                :key="c.id"
                type="button"
                class="mats__chip"
                :aria-pressed="chosen.includes(c.id) ? 'true' : 'false'"
                :data-tid="`library-chip-${c.id}`"
                @click="toggleChip(c.id)"
              >
                {{ c.label }}
              </button>
            </div>
            <ul
              class="mats__list"
              data-tid="library-results"
            >
              <li
                v-for="e in shownLibrary"
                :key="e.id"
                class="mats__lrow"
                :data-tid="`library-row-${e.id}`"
              >
                <span
                  class="mats__swatch"
                  :style="{ background: e.colour }"
                />
                <span class="m3-set__label">
                  <b>{{ e.name }}</b>
                  <span>{{ e.brand }} · {{ e.testedOnM1 ? 'Tested on M1' : e.abrasive ? 'needs a hardened nozzle' : `${e.diameter} mm` }}</span>
                </span>
                <span class="mats__temps">{{ e.nozzle.default }}° · {{ e.bed.default }}°</span>
                <button
                  type="button"
                  class="mats__icon"
                  :aria-label="`Make my own from ${e.brand} ${e.name}`"
                  title="Make my own from this"
                  :data-tid="`library-own-${e.id}`"
                  @click="makeOwn(e)"
                >
                  <frame-icon
                    name="copy"
                    small
                  />
                </button>
                <span
                  v-if="onPrinter(e)"
                  class="mats__on"
                  :data-tid="`library-on-${e.id}`"
                >On {{ printerLabel }}</span>
                <button
                  v-else
                  type="button"
                  class="cbtn cbtn--sm"
                  :data-tid="`library-add-${e.id}`"
                  @click="addEntry(e)"
                >
                  <frame-icon
                    name="plus"
                    small
                  />
                  Add
                </button>
              </li>
              <li
                v-if="!libraryResults.length"
                class="mats__note"
                role="status"
              >
                Nothing in the library matches. Use "Make my own" instead.
              </li>
            </ul>
            <nav
              v-if="pageCount > 1"
              class="mats__pager"
              aria-label="Library pages"
              data-tid="library-pager"
            >
              <button
                type="button"
                class="mats__icon"
                aria-label="Previous page"
                :disabled="page === 0"
                data-tid="library-prev"
                @click="page--"
              >
                <frame-icon
                  name="chevronLeft"
                  small
                />
              </button>
              <span
                role="status"
                data-tid="library-page"
              >Page {{ page + 1 }} of {{ pageCount }} · {{ libraryResults.length }} materials</span>
              <button
                type="button"
                class="mats__icon"
                aria-label="Next page"
                :disabled="page >= pageCount - 1"
                data-tid="library-next"
                @click="page++"
              >
                <frame-icon
                  name="chevronRight"
                  small
                />
              </button>
            </nav>
          </div>
        </div>
      </div>
      <p class="mats__note">
        Adding copies the material onto {{ printerLabel }}, so it works offline. Library entries are read-only; "Make my own from this" copies one into Your presets.
      </p>
    </div>

    <div
      v-if="hasSpoolman"
      class="m3-set"
      data-tid="materials-spools"
    >
      <h3 class="mats__group-title">
        Spools
      </h3>
      <router-link
        :to="spoolmanTo"
        class="m3-set__row mats__link"
      >
        <span class="m3-set__label">
          <b>Track spools with Spoolman</b>
          <span>Spool weight, low-filament warnings, QR scan.</span>
        </span>
        <frame-icon
          name="chevronRight"
          small
        />
      </router-link>
    </div>

    <preset-dialog
      v-if="editing"
      :key="editingKey"
      :value="!!editing"
      :preset="editing"
      @input="onDialogInput"
    />
  </section>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import PresetDialog from './PresetDialog.vue'
import PresetRows, { type PresetRow } from './PresetRows.vue'
import LibraryOffline from './LibraryOffline.vue'
import MaterialLibraryMixin from '@/mixins/material-library'
import BrowserMixin from '@/mixins/browser'
import type { TemperaturePreset } from '@/store/config/types'
import { PANEL_MATERIALS } from '@/services/control/model'
import { isDefaultMaterial } from '@/store/config/default-materials'
import { LIBRARY_CHIPS, brandCounts, searchLibrary, type LibraryEntry } from '@/services/materials/library'
import { byPins, movePin, nudgePin } from '@/services/materials/pins'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug } from '@/services/printer-pages'
import { ownDraft } from './drafts'

const SHOWN = 20

/**
 * Settings › Materials (v3 storyboard): everything on the printer (the four
 * defaults always among them), each with a pin that puts it in the filament
 * picker, in drag order; then the material library to add from, with Your
 * presets as its second tab. Everything here is kept on the printer.
 */
@Component({ components: { PresetDialog, PresetRows, LibraryOffline } })
export default class PresetSettings extends Mixins(MaterialLibraryMixin, BrowserMixin) {
  libraryQuery = ''
  brand: string | null = null
  chosen: string[] = []
  chips = LIBRARY_CHIPS
  page = 0
  tab: 'library' | 'yours' = 'library'
  /** "Make my own" is open: when the new preset arrives, show it in Your presets. */
  awaitingOwn = false
  editing: TemperaturePreset | null = null
  editingKey = 0
  dragging: string | null = null
  dragOver: string | null = null

  created () {
    this.tab = this.hashTab()
  }

  mounted () {
    this.loadLibrary()
  }

  /** The tab the address names: `#presets-yours` is Your presets, so a reload keeps it. */
  hashTab (): 'library' | 'yours' {
    return this.$route?.hash === '#presets-yours' ? 'yours' : 'library'
  }

  @Watch('$route.hash')
  onHash () {
    this.tab = this.hashTab()
  }

  setTab (tab: 'library' | 'yours') {
    this.tab = tab
    this.$router?.replace({ path: this.$route.path, query: this.$route.query, hash: tab === 'yours' ? '#presets-yours' : '#presets' }).catch(() => {})
  }

  /** Left, right, Home and End move between the two tabs, focus with them. */
  moveTab (event: KeyboardEvent) {
    const next = event.key === 'Home' ? 'library' : event.key === 'End' ? 'yours' : this.tab === 'library' ? 'yours' : 'library'
    this.setTab(next)
    this.$nextTick(() => (this.$el.querySelector(`#mats-tab-${next}`) as HTMLElement | null)?.focus({ preventScroll: true }))
  }

  /** A preset made from "Make my own" has arrived: show it. */
  @Watch('ownPresets.length')
  onOwnCount (now: number, before: number) {
    if (this.awaitingOwn && now > before) {
      this.awaitingOwn = false
      this.setTab('yours')
    }
  }

  isOwn (p: TemperaturePreset): boolean {
    if (isDefaultMaterial(p)) return false
    return p.origin === 'own' || (!p.origin && !p.libraryId)
  }

  get ownPresets (): TemperaturePreset[] {
    return byPins(this.printerPresets, this.pins).filter(p => this.isOwn(p))
  }

  get onPrinterPresets (): TemperaturePreset[] {
    return byPins(this.printerPresets, this.pins).filter(p => !this.isOwn(p))
  }

  rowsOf (presets: TemperaturePreset[]): PresetRow[] {
    return presets.map(preset => ({
      preset,
      pinned: this.presetPinned(preset.name),
      swatch: this.swatch(preset),
      subtitle: this.subtitle(preset),
      temps: this.temps(preset)
    }))
  }

  get rowProps () {
    return { pinsFull: this.pinsFull, dragOver: this.dragOver }
  }

  get rowEvents () {
    return {
      edit: this.edit,
      pin: this.togglePresetPin,
      dragstart: this.onDragStart,
      dragover: this.onDragOver,
      dragleave: () => (this.dragOver = null),
      dragend: () => { this.dragging = null; this.dragOver = null },
      drop: this.onDrop,
      nudge: this.nudge
    }
  }

  subtitle (p: TemperaturePreset): string {
    if (this.isOwn(p)) return p.source ? `Yours · from ${p.source}` : 'Yours'
    if (isDefaultMaterial(p)) return `Always on ${this.printerLabel}`
    return p.source ? `From ${p.source}` : `On ${this.printerLabel}`
  }

  temps (p: TemperaturePreset): string {
    const n = p.values?.extruder
    const b = p.values?.heater_bed
    return [n?.active ? `${n.value}°` : '', b?.active ? `${b.value}°` : ''].filter(Boolean).join(' · ')
  }

  swatch (p: TemperaturePreset): string {
    return p.colour ?? PANEL_MATERIALS.find(m => m.name.toUpperCase() === p.name.trim().toUpperCase())?.colour ?? '#8a9597'
  }

  edit (p: TemperaturePreset) {
    this.awaitingOwn = false
    this.editing = p
    this.editingKey++
  }

  /** The sheet closed: a "Make my own" that was cancelled stops waiting (after a moment, as a save arrives as the sheet closes). */
  onDialogInput (open: boolean) {
    if (open) return
    this.editing = null
    window.setTimeout(() => { this.awaitingOwn = false }, 3000)
  }

  makeOwn (e: LibraryEntry | null) {
    this.awaitingOwn = true
    this.editing = ownDraft(e ? this.presetFor(e) : null, this.heaterNames)
    this.editingKey++
  }

  onDragStart (event: DragEvent, p: TemperaturePreset) {
    this.dragging = p.name
    event.dataTransfer?.setData('text/plain', p.name)
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  }

  onDragOver (event: DragEvent, p: TemperaturePreset) {
    if (!this.dragging || !this.presetPinned(p.name)) return
    event.preventDefault()
    this.dragOver = p.name
  }

  onDrop (event: DragEvent, p: TemperaturePreset) {
    event.preventDefault()
    const from = this.dragging ?? event.dataTransfer?.getData('text/plain')
    this.dragging = null
    this.dragOver = null
    if (from && this.presetPinned(p.name)) this.savePins(movePin(this.pins, from, p.name))
  }

  nudge (p: TemperaturePreset, by: -1 | 1) {
    const next = nudgePin(this.pins, p.name, by)
    if (next !== this.pins) {
      this.savePins(next)
      this.$nextTick(() => (this.$el.querySelector(`[data-tid="material-grip-${p.name}"]`) as HTMLElement | null)?.focus())
    }
  }

  get brands () {
    return brandCounts(this.libraryEntries)
  }

  get libraryResults (): LibraryEntry[] {
    return searchLibrary(this.libraryEntries, { text: this.libraryQuery, brand: this.brand, chips: this.chosen })
  }

  get shownLibrary (): LibraryEntry[] {
    const from = Math.min(this.page, this.pageCount - 1) * SHOWN
    return this.libraryResults.slice(from, from + SHOWN)
  }

  get pageCount (): number {
    return Math.max(1, Math.ceil(this.libraryResults.length / SHOWN))
  }

  /** A new search, brand or type starts again at page one. */
  @Watch('libraryQuery')
  @Watch('brand')
  @Watch('chosen')
  backToFirstPage () {
    this.page = 0
  }

  toggleChip (id: string) {
    this.chosen = this.chosen.includes(id) ? this.chosen.filter(c => c !== id) : [...this.chosen, id]
  }

  get hasSpoolman (): boolean {
    return this.$store.getters['server/componentSupport']('spoolman') as boolean
  }

  get spoolmanTo (): string {
    return `${scopedPath('/settings', activeSlug())}#spoolman`
  }
}
</script>

<style lang="scss" scoped>
  .mats {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .mats__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .mats__title {
    flex: 1 1 auto;
    margin: 0;
    font-size: 22px;
    font-weight: 600;
  }

  .mats__search {
    flex: 0 1 260px;
    min-width: 0;
    min-height: 40px;
    padding: 8px 12px;
    border: 1px solid var(--m3d-border);
    border-radius: 10px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font: inherit;
  }

  .mats__libhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 14px;
  }

  .mats__tabs {
    display: flex;
    gap: 4px;
    margin-bottom: 12px;
    border-bottom: 1px solid var(--m3d-border);
  }

  .mats__tab {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    margin-bottom: -1px;
    padding: 0 14px;
    border-bottom: 2px solid transparent;
    color: var(--m3d-text-muted);
    font-size: 14px;

    &[aria-selected="true"] {
      border-bottom-color: var(--m3d-accent);
      color: var(--m3d-text);
      font-weight: 600;
    }

    &:hover {
      color: var(--m3d-text);
    }
  }
  .mats__pager {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 4px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }
  .mats__group-title {
    margin: 0 0 4px;
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .mats__swatch {
    flex: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
  }

  .mats__temps {
    flex: none;
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  .mats__note {
    margin: 6px 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .mats__lib {
    display: grid;
    grid-template-columns: 200px 1fr;
    gap: 16px;
  }

  .mats__lib--phone {
    grid-template-columns: 1fr;

    .mats__brands {
      flex-direction: row;
      overflow-x: auto;
    }

    .mats__brand {
      flex: none;
      gap: 8px;
    }
  }

  .mats__brands {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .mats__brand {
    display: flex;
    justify-content: space-between;
    min-height: 36px;
    padding: 0 10px;
    align-items: center;
    border-radius: 10px;
    color: var(--m3d-text);
    font-size: 14px;
    text-align: left;

    &[aria-pressed="true"] {
      background: var(--m3d-surface-2);
      font-weight: 600;
    }

    &:hover {
      background: var(--m3d-hover);
    }
  }

  .mats__count {
    color: var(--m3d-text-muted);
    font-size: 12px;
  }

  .mats__results {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;

    .mats__search {
      flex: none;
      width: 100%;
    }
  }

  .mats__chips {
    display: flex;
    gap: 6px;
    overflow-x: auto;
  }

  .mats__chip {
    flex: none;
    min-height: 30px;
    padding: 0 12px;
    border: 1px solid var(--m3d-border);
    border-radius: var(--m3d-radius-pill);
    color: var(--m3d-text);
    font-size: 13px;

    &[aria-pressed="true"] {
      border-color: var(--m3d-accent);
      background: var(--m3d-surface-2);
      font-weight: 600;
    }
  }

  .mats__list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .mats__lrow {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 52px;

    & + & {
      border-top: 1px solid var(--m3d-border);
    }
  }

  .mats__icon {
    display: inline-flex;
    padding: 8px;
    border-radius: 10px;
    color: var(--m3d-text-muted);

    &:hover:not(:disabled) {
      background: var(--m3d-hover);
    }

    &:disabled {
      opacity: 0.3;
    }
  }

  .mats__on {
    flex: none;
    padding: 4px 10px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }

  .mats__link {
    color: var(--m3d-text) !important;
    text-decoration: none;
  }
</style>
