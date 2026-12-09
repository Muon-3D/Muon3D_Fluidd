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
    @mousedown="onPress"
    @mouseup="onPressEnd"
  >
    <div
      v-if="variant === 'card'"
      class="tile__stage-v3"
      :class="{ 'tile__stage-v3--offline': tile.state === 'offline' }"
    >
      <div
        class="tile__zg"
        aria-hidden="true"
      >
        <i style="--y: 0.25" />
        <i style="--y: 0.5" />
        <i style="--y: 0.75" />
        <i style="--y: 1" />
        <span
          v-if="hangingProgress !== null"
          class="tile__hang"
          :class="{ 'tile__hang--paused': tile.state === 'paused' }"
          :style="{ height: `calc((100% - 28px) * ${hangingProgress})` }"
          data-tid="hanging-progress"
        >
          <b>{{ progressPercent }}%</b>
        </span>
      </div>
      <div class="tile__well">
        <printer-still
          size="card"
          :printing="isPrintingVisual"
          :offline="tile.state === 'offline'"
        />
      </div>
      <div
        v-if="finishClock"
        class="tile__fclk"
        :class="{ 'tile__fclk--with-menu': actions.length > 0 }"
        :title="finishClock.title"
        data-tid="finish-clock"
      >
        <svg
          viewBox="0 0 52 52"
          role="img"
          :aria-label="finishClock.title"
        >
          <circle
            cx="26"
            cy="26"
            r="24.5"
            class="tile__fclk-bg"
          />
          <g class="tile__fclk-ticks">
            <path d="M26 1.5V3.5M50.5 26H48.5M26 50.5V48.5M1.5 26H3.5" />
          </g>
          <circle
            cx="26"
            cy="26"
            r="20"
            class="tile__fclk-track"
          />
          <circle
            cx="26"
            cy="26"
            r="20"
            class="tile__fclk-arc"
            :stroke-dasharray="finishClockDash"
            transform="rotate(-90 26 26)"
          />
          <text
            x="26"
            y="29.5"
            text-anchor="middle"
            class="tile__fclk-text"
          >{{ finishClock.label }}</text>
        </svg>
      </div>
    </div>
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
          :tone="cardPill.tone"
          data-tid="card-state-pill"
        >
          {{ cardPill.label }}
        </tone-pill>
        <span
          v-if="variant === 'card' && tile.remote"
          class="tile__cloud"
          title="Reached through Muon3D"
          data-tid="cloud-badge"
        >
          <frame-icon
            name="cloud"
            small
          />Cloud
        </span>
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
        data-tid="card-detail"
      >
        <frame-icon
          v-if="tile.remote && variant !== 'card'"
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
      <div
        v-if="variant === 'card'"
        class="tile__heat"
        :class="{ 'tile__heat--cold': !hasHeat }"
        :title="heatTitle"
        data-tid="heat-stripes"
      >
        <span class="tile__heat-track">
          <span
            v-if="nozzleHeat > 0"
            class="tile__heat-fill"
            :style="{ '--t': nozzleHeat.toFixed(3) }"
          />
        </span>
        <span class="tile__heat-track">
          <span
            v-if="plateHeat > 0"
            class="tile__heat-fill"
            :style="{ '--t': plateHeat.toFixed(3) }"
          />
        </span>
        <div
          class="tile__heat-temps"
          data-tid="heat-readout"
        >
          <span>Nozzle {{ nozzleText }}</span>
          <span>Plate {{ plateText }}</span>
        </div>
      </div>
    </div>

    <div
      v-if="variant === 'card'"
      class="tile__qa"
      data-tid="card-quick-actions"
    >
      <button
        type="button"
        class="tile__qa-btn"
        data-tid="card-action-open"
        @click.stop="$emit('open')"
      >
        Open
      </button>
      <button
        type="button"
        class="tile__qa-btn tile__qa-btn--primary"
        :disabled="primaryAction.disabled"
        data-tid="card-action-primary"
        @click.stop="$emit('quick-action', primaryAction.id)"
      >
        {{ primaryAction.label }}
      </button>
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
          <span
            v-if="variant === 'card' && tile.remote"
            class="tile__cloud"
            title="Reached through Muon3D"
            data-tid="cloud-badge"
          >
            <frame-icon
              name="cloud"
              small
            />Cloud
          </span>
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
            v-if="tile.remote && !disabledReason && variant !== 'card'"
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
import {
  cardStatePill,
  finishClockData,
  heatFraction,
  NOZZLE_HEAT_MAX,
  PLATE_HEAT_MAX,
  type FinishClockData
} from '@/services/printers-page/grid'
import type { ThumbState } from '@/components/ui/PrinterThumb.vue'
import PrinterStage from './PrinterStage.vue'
import PrinterStill from './PrinterStill.vue'
import TonePill from './TonePill.vue'

const FINISH_RING_CIRCUMFERENCE = 2 * Math.PI * 20

/**
 * One printer in a bench/group: a 4:5 §1.6 card with M1 still, hanging
 * progress line, finish clock, heat stripes and hover quick actions,
 * or a row in List view, or a selectable checkbox card in pick mode.
 */
@Component({ components: { PrinterStage, PrinterStill, TonePill } })
export default class PrinterTileCard extends Vue {
  @Prop({ type: Object, required: true })
  readonly tile!: PrinterTile

  @Prop({ type: String, default: 'card' })
  readonly variant!: 'card' | 'compact' | 'row'

  @Prop({ type: Array, default: () => [] })
  readonly actions!: CardAction[]

  @Prop({ type: Boolean })
  readonly busy?: boolean

  @Prop({ type: Boolean, default: false })
  readonly controlBusy!: boolean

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

  get isPrintingVisual (): boolean {
    return this.tile.state === 'printing' || this.tile.state === 'paused'
  }

  get thumbState (): ThumbState {
    if (this.isPrintingVisual) return 'printing'
    if (this.tile.state === 'offline') return 'offline'
    return 'idle'
  }

  get cardPill (): { label: string, tone: TileTone } {
    return cardStatePill(this.tile)
  }

  get progressPercent (): number | null {
    const p = this.tile.job?.progress
    if (typeof p !== 'number' || !Number.isFinite(p)) return null
    return Math.max(0, Math.min(100, Math.round(p)))
  }

  get hangingProgress (): number | null {
    if (!this.isPrintingVisual || this.progressPercent === null) return null
    return Math.max(0.04, this.progressPercent / 100)
  }

  get finishClock (): FinishClockData | null {
    if (!this.isPrintingVisual) return null
    return finishClockData(this.tile.job)
  }

  get finishClockDash (): string {
    const frac = this.finishClock?.fraction ?? 0
    return `${(FINISH_RING_CIRCUMFERENCE * frac).toFixed(1)} ${FINISH_RING_CIRCUMFERENCE.toFixed(1)}`
  }

  get nozzleTemp (): number | null {
    if (this.tile.state === 'offline') return null
    return this.tile.temps?.nozzle ?? this.tile.job?.nozzle ?? null
  }

  get plateTemp (): number | null {
    if (this.tile.state === 'offline') return null
    return this.tile.temps?.bed ?? this.tile.job?.bed ?? null
  }

  get nozzleHeat (): number {
    return heatFraction(this.nozzleTemp, NOZZLE_HEAT_MAX)
  }

  get plateHeat (): number {
    return heatFraction(this.plateTemp, PLATE_HEAT_MAX)
  }

  get hasHeat (): boolean {
    return this.nozzleHeat > 0 || this.plateHeat > 0
  }

  get nozzleText (): string {
    return this.nozzleTemp != null ? `${Math.round(this.nozzleTemp)}°C` : '—'
  }

  get plateText (): string {
    return this.plateTemp != null ? `${Math.round(this.plateTemp)}°C` : '—'
  }

  get heatTitle (): string {
    return `Nozzle ${this.nozzleText} · Plate ${this.plateText}`
  }

  get primaryAction (): { id: 'pause' | 'resume' | 'start', label: string, disabled: boolean } {
    if (this.tile.state === 'printing') {
      return { id: 'pause', label: 'Pause', disabled: this.controlBusy }
    }
    if (this.tile.state === 'paused') {
      return { id: 'resume', label: 'Resume', disabled: this.controlBusy }
    }
    return {
      id: 'start',
      label: 'Start',
      disabled: this.tile.state === 'offline' || this.tile.state === 'unreachable'
    }
  }

  get detailText (): string {
    if (this.busy) return 'Connecting…'
    if (this.disabledReason) return this.disabledReason
    if (this.variant !== 'card') {
      if (this.tile.state === 'printing') return this.tile.label === 'Printing' ? 'Printing' : `Printing · ${this.tile.label}`
      return this.tile.state === 'ready' ? `Ready · ${this.tile.detail}` : this.tile.detail
    }
    if (!this.selectable) {
      if (this.isPrintingVisual && this.tile.job?.file) return this.tile.job.file
      // A ready card's line is "Ready · <route>" ("Ready · Connected
      // locally", "Ready · Through hotspot"), as on the old card.
      if (this.tile.state === 'ready') return this.tile.detail ? `Ready · ${this.tile.detail}` : 'Ready'
    }
    return this.tile.detail
  }

  get detailTone (): TileTone | 'muted' {
    if (this.disabledReason) return 'muted'
    if (this.variant === 'card' && !this.selectable) return 'muted'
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

  /** The tile a press started on, even if a scroll before the first drag move retargets the native dragstart. */
  onPress () {
    if (!this.selectable) this.$emit('press')
  }

  onPressEnd () {
    if (!this.selectable) this.$emit('press-end')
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

  .tile--offline.tile--row,
  .tile--offline.tile--selectable {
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
    overflow: hidden;

    &:not(.tile--selectable) {
      aspect-ratio: 4 / 5;
      min-height: 320px;
      border: 1px solid var(--m3d-border);
      border-radius: 14px;
    }

    .tile__stage {
      margin: 8px 8px 0;
    }

    .tile__stage-v3 {
      position: relative;
      flex: 0 0 58%;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px 10px 10px 42px;
      background: var(--m3d-surface-2);
      border-bottom: 1px solid var(--m3d-border);
      overflow: hidden;

      &::before {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        top: 0;
        height: 1px;
        background: var(--m3d-accent);
        opacity: 0.6;
        z-index: 2;
      }
    }

    .tile__well {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
    }

    .tile__zg {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 42px;
      pointer-events: none;

      &::before {
        content: '';
        position: absolute;
        left: 20.5px;
        top: 1px;
        bottom: 12px;
        border-left: 1px dotted var(--m3d-border-strong);
      }

      i {
        position: absolute;
        left: 15px;
        width: 5px;
        height: 1px;
        background: var(--m3d-border-strong);
        top: calc((100% - 28px) * var(--y));
      }
    }

    .tile__stage-v3--offline .tile__zg {
      opacity: 0.45;
    }

    .tile__hang {
      position: absolute;
      left: 20px;
      top: 0;
      width: 2px;
      background: var(--m3d-accent);
      z-index: 3;
      transition: height var(--m3d-motion-base, 240ms) var(--m3d-ease-standard, ease);

      &::after {
        content: '';
        position: absolute;
        left: -3px;
        bottom: -4px;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        border: 2px solid currentColor;
        color: var(--m3d-accent);
        background: var(--m3d-surface-2);
        box-sizing: border-box;
      }

      b {
        position: absolute;
        left: 50%;
        top: calc(100% + 7px);
        transform: translateX(-50%);
        padding: 1px 2px;
        background: var(--m3d-surface-2);
        color: var(--m3d-accent);
        font-family: var(--m3d-font-mono);
        font-size: 10px;
        font-weight: 500;
        line-height: 12px;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
    }

    .tile__hang--paused {
      background: var(--m3d-warning);

      &::after {
        color: var(--m3d-warning);
      }

      b {
        color: var(--m3d-warning);
      }
    }

    .tile__fclk {
      position: absolute;
      top: 10px;
      right: 10px;
      width: 48px;
      height: 48px;
      z-index: 3;

      svg {
        display: block;
        width: 100%;
        height: 100%;
      }
    }

    .tile__fclk--with-menu {
      right: 52px;
    }

    .tile__fclk-bg {
      fill: var(--m3d-surface);
      stroke: var(--m3d-border);
      stroke-width: 1;
    }

    .tile__fclk-ticks {
      stroke: var(--m3d-text-subtle);
      stroke-width: 1;
    }

    .tile__fclk-track {
      fill: none;
      stroke: var(--m3d-border);
      stroke-width: 3;
    }

    .tile__fclk-arc {
      fill: none;
      stroke: var(--m3d-accent);
      stroke-width: 3;
      stroke-linecap: round;
    }

    .tile__fclk-text {
      fill: var(--m3d-text);
      font-family: var(--m3d-font-mono);
      font-size: 10.5px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }

    .tile__text {
      gap: 4px;
      padding: 12px 14px 14px;
    }

    .tile__name {
      font-size: 15px;
      font-weight: 600;
    }

    .tile__heat {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-top: auto;
      padding-top: 8px;
    }

    .tile__heat-track {
      position: relative;
      display: block;
      height: 3px;
      border-radius: 999px;
      background: var(--m3d-border);
      overflow: hidden;
    }

    .tile__heat-fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: calc(var(--t) * 100%);
      border-radius: 999px;
      background: linear-gradient(90deg, #5ab8ff 0%, #80d6d1 35%, #ffc93c 70%, #ff6b5e 100%);
      background-size: calc(100% / var(--t)) 100%;
    }

    .tile__heat-temps {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      min-height: 14px;
      color: var(--m3d-text-muted);
      font-family: var(--m3d-font-mono);
      font-size: 10.5px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      opacity: 0;
      transition: opacity var(--m3d-motion-fast, 160ms) var(--m3d-ease-standard, ease);
    }

    .tile__qa {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 4;
      display: flex;
      gap: 8px;
      padding: 10px 12px 12px;
      background: var(--m3d-surface);
      border-top: 1px solid var(--m3d-border);
      opacity: 0;
      transform: translateY(100%);
      pointer-events: none;
      transition:
        opacity var(--m3d-motion-fast, 160ms) var(--m3d-ease-standard, ease),
        transform var(--m3d-motion-fast, 160ms) var(--m3d-ease-enter, ease);
    }

    .tile__qa-btn {
      flex: 1 1 0;
      height: 34px;
      padding: 0 12px;
      border-radius: 10px;
      background: var(--m3d-surface-2);
      color: var(--m3d-text);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;

      &:hover:not(:disabled) {
        filter: brightness(1.08);
      }

      &:focus-visible {
        outline: 2px solid var(--m3d-accent);
        outline-offset: 2px;
      }

      &:disabled {
        opacity: 0.45;
        cursor: default;
      }
    }

    .tile__qa-btn--primary {
      background: var(--m3d-accent);
      color: var(--m3d-on-accent, #00201e);
    }

    .tile__menu {
      position: absolute;
      top: 10px;
      right: 10px;
      z-index: 4;
      background: var(--m3d-surface);
      color: var(--m3d-text-muted);
      border: 1px solid var(--m3d-border);
      opacity: 0.72;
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

    &:hover .tile__heat-temps,
    &:focus-within .tile__heat-temps {
      opacity: 1;
    }

    &:hover .tile__qa,
    &:focus-within .tile__qa {
      opacity: 1;
      transform: translateY(0);
      pointer-events: auto;
    }
  }

  @media (hover: none) {
    .tile--card .tile__menu {
      opacity: 1;
    }

    .tile--card .tile__heat-temps {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tile,
    .tile--card .tile__hang,
    .tile--card .tile__heat-temps,
    .tile--card .tile__qa,
    .tile__menu {
      transition: none;
    }

    .tile--card .tile__qa {
      transform: none;
    }
  }

  .m3d-reduced-motion {
    .tile,
    .tile--card .tile__hang,
    .tile--card .tile__heat-temps,
    .tile--card .tile__qa,
    .tile__menu {
      transition: none;
    }

    .tile--card .tile__qa {
      transform: none;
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

  .tile__cloud {
    display: inline-flex;
    flex: none;
    gap: 4px;
    align-items: center;
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--m3d-fill);
    color: var(--m3d-text-muted);
    font-size: 11px;
    font-weight: 600;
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
