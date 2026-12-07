<template>
  <div
    v-if="!selectable"
    class="tile"
    :class="[
      `tile--${variant}`,
      {
        'tile--needs': needs,
        'tile--printing': tile.state === 'printing',
        'tile--busy': busy,
        'tile--offline': tile.state === 'offline'
      }
    ]"
    role="button"
    tabindex="0"
    :draggable="draggable ? 'true' : 'false'"
    :data-tid="`printer-tile-${tile.key}`"
    @click="onClick"
    @keydown.self="onKeydown"
    @dragstart="onDragStart"
    @dragend="onDragEnd"
  >
    <printer-stage
      v-if="variant === 'card'"
      :state="thumbState"
      :height="stageHeight"
      class="tile__stage"
    />
    <printer-thumb
      v-else
      :size="variant === 'row' ? 44 : 48"
      :state="thumbState"
    />

    <div class="tile__text">
      <div class="tile__title">
        <span class="tile__name">{{ tile.name }}</span>
        <tone-pill
          v-if="variant === 'card'"
          :tone="tile.tone"
        >
          {{ tile.label }}
        </tone-pill>
      </div>
      <span
        v-if="tile.sharedBy"
        class="tile__tag"
        data-tid="shared-by"
        :title="`from ${tile.sharedBy}`"
      >from {{ tile.sharedBy }}</span>
      <span
        class="tile__detail"
        :class="`tile__detail--${detailTone}`"
      >
        <frame-icon
          v-if="tile.remote"
          name="cloud"
          small
        />
        <v-progress-circular
          v-if="busy"
          data-tid="tile-connecting"
          indeterminate
          size="11"
          width="2"
        />
        {{ detailText }}
      </span>
    </div>

    <v-menu
      v-if="actions.length"
      left
      offset-y
    >
      <template #activator="{ on, attrs }">
        <button
          type="button"
          class="tile__menu"
          :aria-label="`Options for ${tile.name}`"
          v-bind="attrs"
          @click.stop
          v-on="on"
        >
          <frame-icon name="more" />
        </button>
      </template>
      <v-list dense>
        <v-list-item
          v-for="a in actions"
          :key="a.id"
          :disabled="a.disabled"
          :data-action="a.id"
          @click="$emit('action', a.id)"
        >
          <v-list-item-icon class="mr-3">
            <v-icon
              small
              :color="a.danger ? 'error' : undefined"
            >
              {{ a.icon }}
            </v-icon>
          </v-list-item-icon>
          <v-list-item-content>
            <v-list-item-title :class="{ 'error--text': a.danger }">
              {{ a.label }}
            </v-list-item-title>
            <v-list-item-subtitle v-if="a.hint">
              {{ a.hint }}
            </v-list-item-subtitle>
          </v-list-item-content>
        </v-list-item>
      </v-list>
    </v-menu>
    <frame-icon
      v-else-if="variant === 'row'"
      name="chevronRight"
      small
      class="tile__chevron"
    />
  </div>
  <div
    v-else
    class="tile tile--selectable"
    :class="[
      `tile--${variant}`,
      {
        'tile--needs': needs && !selected,
        'tile--printing': tile.state === 'printing' && !selected,
        'tile--busy': busy,
        'tile--offline': tile.state === 'offline',
        'tile--selected': selected,
        'tile--disabled': isDisabled,
        'tile--has-action': !!pickAction
      }
    ]"
    :data-tid="`printer-tile-${tile.key}`"
  >
    <div
      class="tile__pick"
      role="checkbox"
      :aria-checked="selected ? 'true' : 'false'"
      :aria-disabled="isDisabled ? 'true' : undefined"
      tabindex="0"
      data-tid="tile-checkbox"
      @click="onClick"
      @keydown="onKeydown"
    >
      <printer-stage
        v-if="variant === 'card'"
        :state="thumbState"
        :height="stageHeight"
        class="tile__stage"
      />
      <printer-thumb
        v-else
        :size="variant === 'row' ? 44 : 48"
        :state="thumbState"
      />

      <div class="tile__text">
        <div class="tile__title">
          <span class="tile__name">{{ tile.name }}</span>
          <tone-pill
            v-if="variant === 'card'"
            :tone="tile.tone"
          >
            {{ tile.label }}
          </tone-pill>
        </div>
        <span
          v-if="tile.sharedBy"
          class="tile__tag"
          data-tid="shared-by"
          :title="`from ${tile.sharedBy}`"
        >from {{ tile.sharedBy }}</span>
        <span
          class="tile__detail"
          :class="`tile__detail--${detailTone}`"
          :data-tid="disabledReason ? 'tile-disabled-reason' : undefined"
        >
          <frame-icon
            v-if="tile.remote && !disabledReason"
            name="cloud"
            small
          />
          <v-progress-circular
            v-if="showSpinner"
            data-tid="tile-connecting"
            indeterminate
            size="11"
            width="2"
          />
          {{ detailText }}
        </span>
        <span
          v-if="warning && !isDisabled"
          class="tile__warning"
          data-tid="tile-warning"
        >{{ warning }}</span>
      </div>

      <span
        class="tile__check"
        :class="{ 'tile__check--on': selected }"
        aria-hidden="true"
        data-tid="tile-check"
      >
        <frame-icon
          v-if="selected"
          name="check"
          small
        />
      </span>
    </div>

    <button
      v-if="pickAction"
      type="button"
      class="tile__pick-action"
      :disabled="busy || pickAction.disabled"
      :data-tid="`tile-action-${pickAction.id}`"
      @click="$emit('action', pickAction.id)"
    >
      {{ pickAction.label }}
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { CardAction } from '@/services/muon-cloud/directory'
import { needsYou, type PrinterTile, type TileTone } from '@/services/printers-page/model'
import type { ThumbState } from '@/components/ui/PrinterThumb.vue'
import PrinterStage from './PrinterStage.vue'
import TonePill from './TonePill.vue'

/**
 * One printer in a group: a card with the whole M1, a small card when
 * several are printing and room is short, or a row on a phone.
 */
@Component({ components: { PrinterStage, TonePill } })
export default class PrinterTileCard extends Vue {
  @Prop({ type: Object, required: true })
  readonly tile!: PrinterTile

  @Prop({ type: String, default: 'card' })
  readonly variant!: 'card' | 'compact' | 'row'

  @Prop({ type: Array, default: () => [] })
  readonly actions!: CardAction[]

  @Prop({ type: Boolean })
  readonly busy?: boolean

  @Prop({ type: Boolean })
  readonly draggable?: boolean

  @Prop({ type: Number, default: 236 })
  readonly stageHeight!: number

  @Prop({ type: Boolean, default: false })
  readonly selectable!: boolean

  @Prop({ type: Boolean, default: false })
  readonly selected!: boolean

  @Prop({ type: Boolean, default: false })
  readonly disabled!: boolean

  @Prop({ type: String, default: null })
  readonly disabledReason!: string | null

  @Prop({ type: Object, default: null })
  readonly pickAction!: CardAction | null

  @Prop({ type: String, default: null })
  readonly warning!: string | null

  get isDisabled (): boolean {
    return this.disabled || !!this.disabledReason
  }

  get needs (): boolean {
    return needsYou(this.tile.state)
  }

  get showSpinner (): boolean {
    return !!this.busy || (this.selectable && (this.tile.state === 'connecting' || this.tile.state === 'reconnecting'))
  }

  get thumbState (): ThumbState {
    if (this.tile.state === 'printing' || this.tile.state === 'paused') return 'printing'
    if (this.tile.state === 'offline') return 'offline'
    return 'idle'
  }

  get detailText (): string {
    if (this.busy) return 'Connecting…'
    if (this.disabledReason) return this.disabledReason
    if (this.variant !== 'card') {
      if (this.tile.state === 'printing') return this.tile.label === 'Printing' ? 'Printing' : `Printing · ${this.tile.label}`
      return this.tile.state === 'ready' ? `Ready · ${this.tile.detail}` : this.tile.detail
    }
    return this.tile.detail
  }

  get detailTone (): TileTone | 'muted' {
    if (this.disabledReason) return 'muted'
    if (this.tile.state === 'ready' && this.variant === 'card') return 'muted'
    return this.tile.tone
  }

  onClick () {
    if (this.selectable) {
      if (!this.isDisabled) this.$emit('toggle', this.tile.key)
      return
    }
    this.$emit('open')
  }

  onKeydown (event: KeyboardEvent) {
    if (event.key === 'Enter' || event.keyCode === 13) {
      if (this.selectable) event.preventDefault()
      this.onClick()
    } else if (this.selectable && (event.key === ' ' || event.key === 'Spacebar' || event.keyCode === 32)) {
      event.preventDefault()
      this.onClick()
    }
  }

  onDragStart (event: DragEvent) {
    if (!this.selectable) this.$emit('dragstart', event)
  }

  onDragEnd () {
    if (!this.selectable) this.$emit('dragend')
  }
}
</script>

<style lang="scss" scoped>
  .tile {
    position: relative;
    display: flex;
    min-width: 0;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    cursor: pointer;
    transition: box-shadow var(--m3d-duration-fast) var(--m3d-ease), transform var(--m3d-duration-fast) var(--m3d-ease);

    &:hover,
    &:focus-visible {
      box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
      outline: none;
    }
  }

  .tile--needs {
    box-shadow: inset 0 0 0 1.5px var(--m3d-warning) !important;
  }

  .tile--printing {
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--m3d-accent) 32%, transparent);
  }

  .tile--busy {
    opacity: 0.8;
  }

  .tile--offline {
    opacity: 0.6;
    filter: grayscale(0.6);
  }

  .tile--selectable {
    cursor: default;
  }

  .tile__pick {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    border-radius: inherit;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: -2px;
    }
  }

  .tile--card .tile__pick {
    flex-direction: column;
  }

  .tile--compact .tile__pick,
  .tile--row .tile__pick {
    align-items: center;
    gap: 10px;
  }

  .tile--row .tile__pick {
    gap: 12px;
  }

  .tile--selected {
    box-shadow: inset 0 0 0 2px var(--m3d-accent) !important;
  }

  .tile--disabled {
    cursor: default;

    .tile__pick {
      cursor: default;
    }

    .tile__stage,
    .tile__title,
    .tile__tag,
    .tile__detail,
    .tile__check {
      opacity: 0.6;
    }

    &:hover,
    &:focus-visible {
      box-shadow: none;
    }
  }

  .tile--card {
    flex-direction: column;

    .tile__stage {
      margin: 8px 8px 0;
    }

    .tile__text {
      gap: 6px;
      padding: 12px 16px 16px;
    }

    .tile__name {
      font-size: 17px;
    }

    .tile__menu {
      position: absolute;
      top: 14px;
      right: 14px;
      background: rgb(255 255 255 / 70%);
      color: #3a3a3c;
      opacity: 0;
    }

    .tile__check {
      position: absolute;
      top: 14px;
      right: 14px;
      z-index: 1;
    }

    &:hover .tile__menu,
    &:focus-within .tile__menu {
      opacity: 1;
    }
  }

  @media (hover: none) {
    .tile--card .tile__menu {
      opacity: 1;
    }
  }

  .tile--compact,
  .tile--row {
    align-items: center;
    gap: 10px;
    padding: 10px;
  }

  .tile--compact {
    border-radius: 18px;
  }

  // A row in a list says its state in its colour; an outline per row would
  // box each one off from the list.
  .tile--row {
    gap: 12px;
    min-height: 60px;
    padding: 8px 12px 8px 8px;
    border-radius: 0;
    background: transparent;
    box-shadow: none !important;

    &:hover,
    &:focus-visible {
      background: var(--m3d-hover);
    }

    &.tile--selected {
      background: var(--m3d-accent-soft);
      box-shadow: inset 3px 0 0 0 var(--m3d-accent) !important;
    }

    &.tile--disabled:hover,
    &.tile--disabled:focus-visible {
      background: transparent;
    }
  }

  .tile__text {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .tile__title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .tile__name {
    overflow: hidden;
    font-size: 15px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  // Who shared it, the same small tag as on the Bench.
  .tile__tag {
    align-self: flex-start;
    max-width: 100%;
    padding: 1px 6px;
    overflow: hidden;
    border-radius: 6px;
    background: var(--m3d-fill);
    color: var(--m3d-text-muted);
    font-size: 10px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tile__detail {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow: hidden;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tile--compact .tile__detail {
    font-size: 12px;
  }

  .tile__detail--muted,
  .tile__detail--off { color: var(--m3d-text-muted); }
  .tile__detail--ok { color: var(--m3d-success); }
  .tile__detail--run { color: var(--m3d-accent); }
  .tile__detail--warn { color: var(--m3d-warning); }
  .tile__detail--err { color: var(--m3d-danger); }
  .tile__detail--info { color: #6aa8ff; }

  .tile__warning {
    color: var(--m3d-warning);
    font-size: 12px;
    line-height: 1.35;
  }

  .tile__menu {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    color: var(--m3d-text-muted);
    transition: opacity var(--m3d-duration-fast) var(--m3d-ease);

    &:hover {
      background: var(--m3d-hover);
    }
  }

  .tile__chevron {
    color: var(--m3d-text-subtle);
  }

  .tile__check {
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
    transition: background var(--m3d-duration-fast) var(--m3d-ease), border-color var(--m3d-duration-fast) var(--m3d-ease);
  }

  .tile__check--on {
    border-color: var(--m3d-accent);
    background: var(--m3d-accent);
  }

  .tile__pick-action {
    align-self: flex-start;
    margin-top: 4px;
    padding: 4px 12px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }

    &:hover:not(:disabled) {
      filter: brightness(1.1);
    }
  }

  .tile--card.tile--has-action .tile__text {
    padding-bottom: 8px;
  }

  .tile--card .tile__pick-action {
    margin: 0 16px 14px;
  }

  .tile--compact .tile__pick-action,
  .tile--row .tile__pick-action {
    flex: none;
    align-self: center;
    margin-top: 0;
  }
</style>
