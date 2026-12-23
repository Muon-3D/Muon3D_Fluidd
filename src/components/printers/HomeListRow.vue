<template>
  <tr
    class="hrow tile tile--row"
    :class="{ 'hrow--offline': offline || noAccess, 'tile--offline': offline || noAccess }"
    :data-tid="`printer-tile-${tile.key}`"
    @click="onRowClick"
  >
    <td class="hrow__printer">
      <a
        class="hrow__link"
        draggable="false"
        :href="href"
        :aria-label="`Open ${tile.name}`"
        :data-tid="`home-card-open-${tile.key}`"
        @click="open"
      >
        <printer-still
          class="hrow__thumb"
          size="row"
          :offline="offline || noAccess"
          aria-hidden="true"
        />
        <span class="hrow__id">
          <b :title="tile.name">{{ tile.name }}</b>
          <span
            v-if="tile.sharedBy"
            class="tile__detail"
            data-tid="shared-by"
            :title="`from ${tile.sharedBy}`"
          >from {{ tile.sharedBy }}</span>
          <span
            class="tile__detail"
            data-tid="card-detail"
            :title="routeDetail"
          ><v-progress-circular
            v-if="connecting && narrow"
            class="hrow__spin"
            indeterminate
            size="11"
            width="2"
            data-tid="tile-connecting"
            aria-hidden="true"
          />{{ routeDetail }}</span>
        </span>
      </a>
      <printer-route-problem
        v-if="problem"
        :problem="problem"
        @choose="onProblem"
        @click.native.stop
      />
    </td>
    <td class="hrow__state">
      <tone-pill :tone="pill.tone">
        {{ pill.label }}
      </tone-pill>
    </td>
    <td
      class="hrow__job"
      :title="tile.job?.file || undefined"
    >
      <v-progress-circular
        v-if="connecting && !narrow"
        indeterminate
        size="11"
        width="2"
        data-tid="tile-connecting"
        aria-hidden="true"
      />
      {{ tile.job?.file || '—' }}
    </td>
    <td class="hrow__progress">
      <span
        v-if="progress !== null"
        class="hrow__bar"
        :style="{ '--hrow-progress': progress / 100 }"
        role="img"
        :aria-label="`${progress}%`"
      />
      <template v-else>
        —
      </template>
    </td>
    <td class="hrow__left">
      <timer-pill
        v-if="secondsLeft !== null"
        plain
        :seconds-left="secondsLeft"
        :reported-at="reportedAt"
        :paused="tile.state === 'paused'"
        @description="description = $event"
      />
      <span
        v-if="secondsLeft !== null"
        class="d-sr-only"
      >{{ description }}</span>
      <template v-else>
        –
      </template>
    </td>
    <td class="hrow__routes">
      <route-icons
        :facts="facts"
        :printer-key="tile.key"
        @connect="connectIcon"
      />
    </td>
    <td class="hrow__heat">
      <span
        v-for="heater in heaters"
        :key="heater.label"
        :title="`${heater.label}: ${heater.temperature} °C`"
        role="img"
        :aria-label="`${heater.label}: ${heater.temperature} °C`"
        :style="{ '--hrow-heat': heater.fraction }"
      />
    </td>
    <td class="hrow__bench">
      {{ tile.groupName || '' }}
    </td>
    <td class="hrow__more">
      <printer-stop
        :printing="tile.state === 'printing' || tile.state === 'paused'"
        :entry="tile.entry"
        :name="tile.name"
        :printer-key="tile.key"
      />
      <tile-actions
        v-if="options.length"
        :name="tile.name"
        :actions="options"
        @action="onOption"
      />
    </td>
  </tr>
</template>

<script lang="ts">
import { Component, Prop } from 'vue-property-decorator'
import HomeCard from './HomeCard.vue'
import TileActions from './TileActions.vue'
import PrinterRouteProblem from '@/components/muon-cloud/PrinterRouteProblem.vue'
import { rowDetail } from '@/services/printers-page/grid'
import type { CardAction } from '@/services/muon-cloud/directory'

/** The list uses the same status, clock and connection actions as the grid. */
@Component({ components: { TileActions, PrinterRouteProblem } })
export default class HomeListRow extends HomeCard {
  @Prop({ type: Array, required: true }) readonly actions!: CardAction[]

  get options (): CardAction[] {
    if (!this.menuContext.canShare) return this.actions
    const share = { id: 'share', label: this.$t('app.home_card_menu.share').toString(), icon: '$addAccount' }
    return [share, ...this.actions]
  }

  onOption (id: string) {
    if (id === 'share') this.$emit('action', { id })
    else this.$emit('option', id)
  }

  /** No room for the job column (the styles below, under 600px): what it shows goes under the name. */
  get narrow (): boolean {
    return !!this.$vuetify?.breakpoint?.xsOnly
  }

  get progress () {
    return this.printing ? this.tile.job?.progress ?? null : null
  }

  get routeDetail () {
    return this.offline || this.noAccess ? this.baseDetail : rowDetail(this.tile, this.busy)
  }

  get heaters () {
    return [
      { label: 'Nozzle', temperature: this.tile.temps?.nozzle, max: 300 },
      { label: 'Plate', temperature: this.tile.temps?.bed, max: 120 }
    ].filter(heater => heater.temperature != null)
      .map(heater => ({ ...heater, fraction: Math.min(1, Math.max(0, heater.temperature! / heater.max)) }))
  }

  /** A click anywhere on the row opens the printer, except on what has its own job. */
  onRowClick (event: MouseEvent) {
    const target = event.target as HTMLElement
    if (target.closest('a, button, .route-ic, [role="menu"], .v-dialog')) return
    this.$emit('action', { id: 'open' })
  }
}
</script>

<style lang="scss" scoped>
  .hrow {
    cursor: pointer;
    border-top: 1px solid var(--m3d-border);

    &:hover, &:focus-within { background: var(--m3d-surface); }

    td {
      height: 60px;
      padding: 6px 10px;
      vertical-align: middle;
      white-space: nowrap;
    }
  }

  .hrow--offline td:not(.hrow__more) { opacity: 0.6; }

  .hrow__link {
    display: flex;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;

    b { overflow: hidden; font: 600 15px var(--m3d-font-title); text-overflow: ellipsis; }
    &:focus-visible { outline: 2px solid var(--m3d-focus-ring); outline-offset: 2px; }
    .printer-still { flex: none; width: 44px; }
  }

  .hrow__id {
    display: grid;
    min-width: 0;
  }

  .tile__detail {
    max-width: 220px;
    overflow: hidden;
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hrow__spin { margin-right: 5px; }

  .hrow__job {
    max-width: 220px;
    overflow: hidden;
    color: var(--m3d-text-muted);
    text-overflow: ellipsis;
  }

  .hrow__bar {
    display: block;
    width: 120px;
    height: 4px;
    border-radius: var(--m3d-radius-pill);
    background: linear-gradient(90deg, var(--m3d-accent) calc(var(--hrow-progress) * 100%), var(--m3d-accent-soft) 0);
  }

  .hrow__heat {
    span {
      display: block;
      width: 96px;
      height: 3px;
      margin: 3px 0;
      border-radius: var(--m3d-radius-pill);
      background: linear-gradient(90deg, var(--m3d-accent) calc(var(--hrow-heat) * 100%), var(--m3d-accent-soft) 0);
    }
  }

  .hrow__bench {
    color: var(--m3d-text-muted);
    font: 500 11px var(--m3d-font-mono);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hrow__more { white-space: nowrap; }

  // STOP stands clear of ⋯: a slip on one must not be a press on the other.
  .hrow__more :deep(.pstop-wrap) { margin-right: 8px; }

  // The ⋯ only: STOP keeps its own red, size and type.
  .hrow__more :deep(.tile__menu) {
    width: 32px;
    height: 32px;
    border-radius: var(--m3d-radius-pill);
    color: var(--m3d-text);
    font-size: 17px;

    display: inline-block;
    vertical-align: middle;

    &:focus-visible { opacity: 1; outline: 2px solid var(--m3d-focus-ring); }
  }

  // Phone: the job takes the width that is left and is cut with an ellipsis, so ⋯ stays on screen.
  @media (max-width: 699px) {
    .hrow__id { max-width: 30vw; }
    .hrow__job { width: 100%; max-width: 0; }
  }

  // Narrower still: STOP needs room, and the printer's name must never be the thing that goes: which printer a STOP
  // is for has to be read. The job column goes and the state is its coloured dot: the line under the name says both
  // (and takes the connecting spinner).
  @media (max-width: 599px) {
    .hrow td { padding: 6px 4px; }
    .hrow .hrow__printer { padding-left: 10px; }
    .hrow__id { min-width: 80px; }
    .hrow__job { display: none; }
    // Still read out, not drawn.
    .hrow__state :deep(.tone-pill) { gap: 0; padding: 0 6px; font-size: 0; }
    .hrow__more :deep(.pstop-wrap) { flex-direction: column; gap: 2px; }
  }
</style>
