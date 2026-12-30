<template>
  <div
    class="now"
    :class="[`now--${variant}`, { 'now--paused': paused, 'now--no-part': !thumbnail }]"
    :data-tid="`printing-now-${tile.key}`"
  >
    <printer-stage
      state="printing"
      class="now__stage"
      :height="variant === 'card' ? 190 : undefined"
    >
      <template v-if="variant === 'card'">
        <tone-pill
          class="now__pill now__pill--state"
          :tone="tile.tone"
        >
          {{ stateText }}
        </tone-pill>
        <span
          v-if="material"
          class="now__pill now__pill--material"
          data-tid="printing-now-material"
        >
          <i
            v-if="material.colour"
            class="now__dot"
            :style="{ background: material.colour }"
          />
          {{ material.name || colourLabel }}
        </span>
      </template>
      <div
        v-if="thumbnail && variant === 'card'"
        class="now__part-small"
      >
        <img
          :src="thumbnail"
          alt=""
        >
      </div>
    </printer-stage>

    <div class="now__body">
      <div class="now__who">
        <span class="now__name">{{ tile.name }}</span>
        <span class="now__where">
          <frame-icon
            v-if="tile.remote"
            name="cloud"
            small
          />
          {{ where }}
        </span>
      </div>

      <div
        v-if="file"
        class="now__file"
      >
        {{ file }}
      </div>

      <div class="now__numbers">
        <span :class="tile.stale ? 'now__dated' : 'now__percent'">{{ percentText }}</span>
        <span
          v-if="leftText"
          class="now__figure"
        >
          <span class="now__figure-main">{{ leftText }}</span>
          <span
            v-if="variant === 'wide' && doneAt"
            class="now__figure-sub"
          >done about {{ doneAt }}</span>
          <span
            v-else-if="doneAt"
            class="now__figure-sub"
          >{{ doneAt }}</span>
        </span>
        <span
          v-if="variant === 'wide' && job && job.layer != null && job.layers"
          class="now__figure"
        >
          <span class="now__figure-main">{{ job.layer }} / {{ job.layers }}</span>
          <span class="now__figure-sub">layer</span>
        </span>
      </div>
      <div class="now__bar">
        <i :style="{ width: `${job && job.progress != null ? job.progress : 0}%` }" />
      </div>

      <div
        v-if="chips.length"
        class="now__chips"
        data-tid="printing-now-chips"
      >
        <span
          v-for="chip in chips"
          :key="chip"
          class="now__chip"
        >{{ chip }}</span>
      </div>

      <div class="now__actions">
        <stop-mark
          :entry="tile.entry"
          :printer-key="`now-${tile.key}`"
        />
        <tile-actions
          button-class="now__btn now__btn--square now__menu"
          :entry="tile.entry"
          :name="tile.name"
          :label="`Printing options for ${tile.name}`"
          :actions="[]"
        />
        <button
          type="button"
          class="now__btn now__btn--primary"
          data-tid="printing-now-open"
          @click="$emit('open')"
        >
          {{ variant === 'wide' ? `Open ${tile.name}` : 'Open' }}
        </button>
        <template v-if="controllable">
          <button
            type="button"
            class="now__btn"
            :class="{ 'now__btn--square': variant === 'card' }"
            :aria-label="actionLabel"
            :title="actionLabel"
            data-tid="printing-now-pause"
            :disabled="busy || resumeBlocked"
            @click="$emit(paused ? 'resume' : 'pause')"
          >
            <v-icon small>
              {{ paused ? '$resume' : '$pause' }}
            </v-icon>
            <template v-if="variant === 'wide'">
              {{ actionLabel }}
            </template>
          </button>
          <button
            type="button"
            class="now__btn now__btn--danger"
            :class="{ 'now__btn--square': variant === 'card' }"
            aria-label="Stop print"
            title="Stop print"
            data-tid="printing-now-stop"
            :disabled="busy"
            @click="$emit('stop')"
          >
            <v-icon small>
              $cancel
            </v-icon>
            <template v-if="variant === 'wide'">
              Stop print
            </template>
          </button>
        </template>
      </div>

      <new-key-note
        v-if="tile.entry.older"
        :entry="tile.entry"
      />
    </div>

    <div
      v-if="thumbnail && variant === 'wide'"
      class="now__part"
    >
      <img
        :src="thumbnail"
        alt=""
      >
      <span class="now__part-label">The part</span>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { canResume, type PrinterTile, type TileJob } from '@/services/printers-page/model'
import { shortDuration } from '@/util/short-duration'
import { colourName } from '@/services/control/model'
import PrinterStage from './PrinterStage.vue'
import TonePill from './TonePill.vue'
import TileActions from './TileActions.vue'
import NewKeyNote from './NewKeyNote.vue'
import StopMark from './StopMark.vue'

/**
 * A printer printing now: wide when it is the only one, side by side when
 * several are. Pause and Stop are offered for the printer Fluidd is on,
 * whose controls this page holds; any other opens first.
 */
@Component({ components: { NewKeyNote, PrinterStage, TonePill, TileActions, StopMark } })
export default class PrintingNowCard extends Vue {
  @Prop({ type: Object, required: true })
  readonly tile!: PrinterTile

  @Prop({ type: String, default: 'card' })
  readonly variant!: 'wide' | 'card'

  /** The part's picture from its G-code, when this browser can read it. */
  @Prop({ type: String, default: null })
  readonly thumbnail!: string | null

  @Prop({ type: Boolean })
  readonly controllable?: boolean

  /** A pause, resume or stop was just sent: the buttons wait, so a double click sends once. */
  @Prop({ type: Boolean })
  readonly busy?: boolean

  @Prop({ type: Boolean })
  readonly opening?: boolean

  get resumeBlocked (): boolean {
    return this.paused && !canResume(this.tile, this.opening)
  }

  get actionLabel (): string {
    return this.resumeBlocked ? 'Resume once the printer answers' : this.paused ? 'Resume' : 'Pause'
  }

  get job (): TileJob | null {
    return this.tile.job
  }

  get paused (): boolean {
    return (this.tile.lastPrint ?? this.tile.state) === 'paused'
  }

  get file (): string | null {
    return this.job?.file ? this.tile.detail : null
  }

  get where (): string {
    const route = this.tile.remote ? 'remote' : 'on this network'
    return this.tile.groupName ? `${this.tile.groupName} · ${route}` : route
  }

  get percentText (): string {
    if (this.tile.stale) return this.tile.label
    if (this.paused) return 'Paused'
    return this.job?.progress != null ? `${this.job.progress}%` : 'Printing'
  }

  get leftText (): string | null {
    const left = this.job?.secondsLeft
    return left != null && left > 0 ? `${shortDuration(left)} left` : null
  }

  get doneAt (): string | null {
    const left = this.job?.secondsLeft
    if (left == null || left <= 0) return null
    const at = new Date(Date.now() + left * 1000)
    return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  }

  /** The pill says the state from the label; a percent there is the big number below, so it reads Printing. */
  get stateText (): string {
    return /%$/.test(this.tile.label) ? 'Printing' : this.tile.label
  }

  get material () {
    const m = this.job?.material
    return m && (m.name || m.colour) ? m : null
  }

  get colourLabel (): string {
    return this.material?.colour ? colourName(this.material.colour) : ''
  }

  get chips (): string[] {
    const chips: string[] = []
    const material = this.variant === 'wide' ? this.job?.material : null
    if (material?.name || material?.colour) {
      chips.push([material.name, material.colour ? colourName(material.colour) : ''].filter(Boolean).join(' · '))
    }
    chips.push(...this.tile.heaterLines ?? [])
    return chips
  }
}
</script>

<style lang="scss" scoped>
  .now {
    display: grid;
    min-width: 0;
    overflow: hidden;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .now--wide {
    grid-template-columns: minmax(240px, 360px) minmax(0, 1fr) minmax(200px, 340px);
    min-height: 400px;

    .now__stage {
      margin: 10px;
    }

    .now__body {
      gap: 18px;
      padding: 28px 28px 24px 18px;
    }

    .now__file {
      font-size: 34px;
      line-height: 1.08;
    }

    .now__percent {
      font-size: 56px;
      line-height: 1;
      letter-spacing: -0.02em;
    }

    .now__bar {
      height: 8px;
    }
  }

  .now--wide.now--no-part {
    grid-template-columns: minmax(240px, 360px) minmax(0, 1fr);
  }

  .now--card {
    display: flex;
    flex-direction: column;

    .now__stage {
      margin: 10px 10px 0;
    }

    .now__body {
      gap: 10px;
      padding: 14px 18px 18px;
    }

    .now__who {
      justify-content: space-between;
    }

    .now__name {
      font-size: 17px;
    }

    .now__file {
      font-size: 15px;
      font-weight: 500;
    }

    .now__numbers {
      justify-content: space-between;
    }

    .now__percent {
      font-size: 30px;
      font-weight: 700;
      line-height: 1;
    }

    .now__figure {
      flex-direction: row;
      gap: 6px;
      align-items: baseline;
    }

    .now__figure-main,
    .now__figure-sub {
      font-size: 14px;
      font-weight: 400;
      color: var(--m3d-text-muted);
    }

    .now__actions {
      margin-top: 4px;
    }

    .now__btn--primary {
      flex: 1 1 auto;
    }
  }

  .now__body {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .now__pill {
    position: absolute;
    top: 14px;
    z-index: 1;
  }

  .now__pill--state {
    left: 14px;
    border-radius: 999px;
    background: rgb(0 0 0 / 70%);
  }

  .now__pill--material {
    right: 14px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgb(0 0 0 / 55%);
    color: #fff;
    font-size: 12px;
    font-weight: 600;
  }

  .now__dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgb(255 255 255 / 35%);
  }

  .now__who {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }

  .now__name {
    font-size: 15px;
    font-weight: 600;
    white-space: nowrap;
  }

  .now__where {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    overflow: hidden;
    color: var(--m3d-text-subtle);
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .now__file {
    overflow: hidden;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .now__numbers {
    display: flex;
    align-items: baseline;
    gap: 24px;
    font-variant-numeric: tabular-nums;
  }

  .now__dated {
    font-size: 14px;
    color: inherit;
  }

  .now__percent {
    color: var(--m3d-accent);
    font-weight: 700;
  }

  .now--paused .now__percent {
    color: var(--m3d-warning);
  }

  .now__figure {
    display: flex;
    flex-direction: column;
  }

  .now__figure-main {
    font-size: 20px;
    font-weight: 600;
  }

  .now__figure-sub {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .now__bar {
    height: 6px;
    overflow: hidden;
    border-radius: 3px;
    background: var(--m3d-surface-2);

    i {
      display: block;
      height: 100%;
      border-radius: 3px;
      background: var(--m3d-accent);
      transition: width var(--m3d-duration-base) var(--m3d-ease);
    }
  }

  .now--paused .now__bar i {
    background: var(--m3d-warning);
  }

  .now__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .now__chip {
    display: inline-flex;
    align-items: center;
    height: 30px;
    padding: 0 12px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  .now__actions {
    display: flex;
    gap: 8px;
    margin-top: auto;
  }

  .now__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 40px;
    padding: 0 16px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;

    .v-icon {
      color: inherit !important;
    }

    &:hover {
      filter: brightness(1.12);
    }
  }

  .now__btn--primary {
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, #00201e);
  }

  .now__btn--danger {
    background: color-mix(in srgb, var(--m3d-danger) 16%, transparent);
    color: var(--m3d-danger);
  }

  .now__btn--square {
    width: 40px;
    padding: 0;
  }

  .now__part {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 10px 10px 10px 0;
    border-radius: 18px;
    background: radial-gradient(90% 80% at 50% 45%, #1d2a2a 0%, #121516 70%);

    img {
      width: 72%;
      height: 72%;
      object-fit: contain;
    }
  }

  .now__part-label {
    position: absolute;
    top: 14px;
    left: 16px;
    color: var(--m3d-text-muted);
    font-family: var(--m3d-font-mono);
    font-size: 11px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .now__part-small {
    position: absolute;
    right: 12px;
    bottom: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 96px;
    height: 96px;
    border-radius: 14px;
    background: radial-gradient(90% 80% at 50% 45%, #1d2a2a 0%, #121516 75%);

    img {
      width: 86%;
      height: 86%;
      object-fit: contain;
    }
  }

  @media (max-width: 1100px) {
    .now--wide,
    .now--wide.now--no-part {
      grid-template-columns: minmax(200px, 300px) minmax(0, 1fr);

      .now__part {
        display: none;
      }

      .now__file {
        font-size: 26px;
      }

      .now__percent {
        font-size: 44px;
      }
    }
  }
</style>
