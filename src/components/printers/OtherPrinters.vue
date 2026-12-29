<template>
  <div
    v-if="!isPick"
    class="rows"
    data-tid="other-list"
  >
    <article
      v-for="tile in tiles"
      :key="tile.key"
      class="row other"
      role="link"
      tabindex="0"
      :aria-label="[`Open ${tile.name}`, ...(tile.heaterLines || [])].join(' · ')"
      @click="onRowClick(tile)"
      @keydown.enter.prevent="onRowClick(tile)"
      @keydown.space.prevent="onRowClick(tile)"
    >
      <span class="row__icon other__icon">
        <foreign-silhouette :form-factor="record(tile).formFactor" />
      </span>
      <div class="row__text">
        <span class="row__title">{{ tile.name }}</span>
        <span
          v-for="line in tile.heaterLines"
          :key="line"
          class="heater-line"
        >{{ line }}</span>
        <span class="row__sub">
          {{ brand(tile) }}<template v-if="record(tile).model"> · {{ record(tile).model }}</template>
          · {{ record(tile).via === 'direct' ? 'direct' : `through ${record(tile).m1Name || 'M1'}` }}
        </span>
      </div>
      <tone-pill :tone="tile.tone">
        {{ tile.label }}
      </tone-pill>
      <v-menu
        left
        offset-y
      >
        <template #activator="{ on, attrs }">
          <button
            type="button"
            class="icon-btn"
            :aria-label="`Options for ${tile.name}`"
            v-bind="attrs"
            v-on="on"
            @click.stop
            @keydown.stop
          >
            <frame-icon name="more" />
          </button>
        </template>
        <v-list dense>
          <v-list-item
            disabled
            data-tid="foreign-link-unavailable"
          >
            <v-list-item-content>
              <v-list-item-title>Link printer</v-list-item-title>
              <v-list-item-subtitle>Other brands can only be saved in this browser.</v-list-item-subtitle>
            </v-list-item-content>
          </v-list-item>
          <v-list-item @click.stop="$emit('forget', tile)">
            <v-list-item-title class="error--text">
              Forget
            </v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </article>
  </div>
  <div
    v-else
    class="rows"
    data-tid="other-list"
  >
    <article
      v-for="tile in tiles"
      :key="tile.key"
      class="row other other--pick-item"
      :class="{
        'other--selected': isSelected(tile.key),
        'other--disabled': !pickOf(tile).ok
      }"
      :data-tid="`other-${tile.key}`"
    >
      <div
        class="other__pick"
        role="checkbox"
        :aria-checked="isSelected(tile.key) ? 'true' : 'false'"
        :aria-disabled="!pickOf(tile).ok ? 'true' : undefined"
        tabindex="0"
        data-tid="other-checkbox"
        @click="onRowClick(tile)"
        @keydown.enter.prevent="onRowClick(tile)"
        @keydown.space.prevent="onRowClick(tile)"
      >
        <span class="row__icon other__icon">
          <foreign-silhouette :form-factor="record(tile).formFactor" />
        </span>
        <div class="row__text">
          <span class="row__title">{{ tile.name }}</span>
          <span
            v-for="line in tile.heaterLines"
            :key="line"
            class="heater-line"
          >{{ line }}</span>
          <span
            v-if="pickOf(tile).reason"
            class="row__sub"
            data-tid="other-disabled-reason"
          >{{ pickOf(tile).reason }}</span>
          <span
            v-else
            class="row__sub"
          >
            {{ brand(tile) }}<template v-if="record(tile).model"> · {{ record(tile).model }}</template>
            · {{ record(tile).via === 'direct' ? 'direct' : `through ${record(tile).m1Name || 'M1'}` }}
          </span>
          <span
            v-if="pickOf(tile).ok && warningOf(tile)"
            class="row__sub tone--warn"
            data-tid="tile-warning"
          >{{ warningOf(tile) }}</span>
        </div>
        <tone-pill :tone="tile.tone">
          {{ tile.label }}
        </tone-pill>
        <span
          class="other__check"
          :class="{ 'other__check--on': isSelected(tile.key) }"
          aria-hidden="true"
          data-tid="other-check"
        >
          <frame-icon
            v-if="isSelected(tile.key)"
            name="check"
            small
          />
        </span>
      </div>
    </article>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { PrinterTile } from '@/services/printers-page/model'
import { pickable, type PickIntent, type Pickability } from '@/services/printers-page/pick'
import type { ForeignPrinterRecord } from '@/services/foreign-printers/types'
import { foreignBrand } from '@/services/foreign-printers/brands'
import ForeignSilhouette from '@/components/foreign/ForeignSilhouette.vue'
import TonePill from './TonePill.vue'

/** Printers saved in this browser that are not M1s (other brands): a row each, with Forget in the menu. */
@Component({ components: { ForeignSilhouette, TonePill } })
export default class OtherPrinters extends Vue {
  @Prop({ type: Array, required: true })
  readonly tiles!: PrinterTile[]

  @Prop({ type: String, default: 'open' })
  readonly mode!: 'open' | 'pick'

  @Prop({ type: Array, default: () => [] })
  readonly selected!: string[]

  @Prop({ type: String, default: 'print' })
  readonly intent!: PickIntent

  @Prop({ type: Function, default: null })
  readonly pickabilityFor!: ((tile: PrinterTile) => Pickability) | null

  @Prop({ type: Function, default: null })
  readonly warningFor!: ((tile: PrinterTile) => string | null) | null

  get isPick (): boolean {
    return this.mode === 'pick'
  }

  pickOf (tile: PrinterTile): Pickability {
    return this.pickabilityFor ? this.pickabilityFor(tile) : pickable(tile, this.intent)
  }

  warningOf (tile: PrinterTile): string | null {
    return this.warningFor ? this.warningFor(tile) : null
  }

  isSelected (key: string): boolean {
    return this.selected.includes(key)
  }

  onRowClick (tile: PrinterTile) {
    if (this.isPick) {
      if (this.pickOf(tile).ok) this.$emit('toggle', tile.key)
      return
    }
    this.$emit('open', tile)
  }

  record (tile: PrinterTile): ForeignPrinterRecord {
    return tile.entry.foreign!.record
  }

  brand (tile: PrinterTile): string {
    return foreignBrand(this.record(tile).kind).label
  }
}
</script>

<style lang="scss" scoped>
  .other { cursor: pointer; }
  .other:focus-visible { outline: 2px solid var(--m3d-accent); outline-offset: -2px; }
  .other--pick-item { cursor: default; }
  .other__icon { overflow: hidden; }

  .other__pick {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 14px;
    min-width: 0;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
      border-radius: 10px;
    }
  }

  .other--selected {
    background: var(--m3d-accent-soft);
    box-shadow: inset 3px 0 0 0 var(--m3d-accent);
  }

  .other--disabled {
    cursor: default;

    .other__pick {
      cursor: default;
    }

    .row__icon,
    .row__text,
    .other__check {
      opacity: 0.6;
    }
  }

  .other__check {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 2px solid var(--m3d-border-strong);
    border-radius: 8px;
    background: var(--m3d-surface);
    color: var(--m3d-on-accent, #00201e);
  }

  .other__check--on {
    border-color: var(--m3d-accent);
    background: var(--m3d-accent);
  }
  .heater-line { display: block; font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
</style>
