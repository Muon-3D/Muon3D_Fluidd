<template>
  <header class="phead">
    <div class="phead__bar">
      <h1
        class="phead__title"
        data-tid="page-title"
      >
        All printers
      </h1>
      <div class="phead__filters">
        <slot />
      </div>
      <div class="phead__tools">
        <div
          :class="showView ? 'seg' : 'phead__reserve'"
          :aria-hidden="showView ? undefined : 'true'"
          role="group"
          aria-label="View"
        >
          <button
            type="button"
            :disabled="!showView"
            :class="{ on: view === 'cards' }"
            :aria-pressed="view === 'cards' ? 'true' : 'false'"
            data-tid="view-grid"
            @click="$emit('update:view', 'cards')"
          >
            Grid
          </button>
          <button
            type="button"
            :disabled="!showView"
            :class="{ on: view === 'list' }"
            :aria-pressed="view === 'list' ? 'true' : 'false'"
            data-tid="view-list"
            @click="$emit('update:view', 'list')"
          >
            List
          </button>
        </div>
        <button
          v-if="bluetoothSearch"
          type="button"
          class="phead__bt"
          data-tid="connect-bluetooth"
          aria-label="Connect over Bluetooth"
          title="Connect over Bluetooth"
          :disabled="bluetoothOff || connecting"
          @click="$emit('connect-bluetooth')"
        >
          <frame-icon
            name="bluetooth"
            small
          />
        </button>
        <button
          v-if="links"
          type="button"
          class="phead__links"
          data-tid="links-size"
          :aria-expanded="links === 'full' ? 'true' : 'false'"
          :aria-label="linksLabel"
          :title="linksLabel"
          @click="$emit('toggle-links')"
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
          ><path :d="links === 'full' ? 'M5 4h14M6 13l6-6 6 6M6 20l6-6 6 6' : 'M5 4h14M6 7l6 6 6-6M6 14l6 6 6-6'" /></svg>
          <span>{{ linksLabel }}</span>
        </button>
      </div>
      <!-- Not drawn (KAN-13415): the page shows its printers. Someone who can't see it hears the count, and when it changes. -->
      <p
        class="phead__summary"
        role="status"
        data-tid="printers-summary"
      >
        {{ summary }}
      </p>
    </div>
    <p
      v-if="!bluetoothSearch"
      class="phead__quiet"
      data-tid="bluetooth-needs-chrome"
    >
      <bluetooth-why-text :why="bluetoothWhy" />
    </p>
  </header>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import BluetoothWhyText from './BluetoothWhyText.vue'
import type { BluetoothWhy } from '@/services/muon-ble/unavailable'

@Component({ components: { BluetoothWhyText } })
export default class PrintersHeader extends Vue {
  @Prop({ type: String, default: '' })
  readonly summary!: string

  @Prop({ type: String, default: 'cards' })
  readonly view!: 'cards' | 'list'

  @Prop({ type: Boolean })
  readonly showView?: boolean

  @Prop({ type: Boolean })
  readonly connecting!: boolean

  /** Web Bluetooth is here (Chromium, secure context). */
  @Prop({ type: Boolean })
  readonly bluetoothSearch?: boolean

  @Prop({ type: Boolean })
  readonly bluetoothOff?: boolean

  /** Why Bluetooth cannot be used here, said plainly. */
  @Prop({ type: Object, default: null })
  readonly bluetoothWhy!: BluetoothWhy | null

  /** How the cards above are shown; '' where there are none. */
  @Prop({ type: String, default: '' })
  readonly links!: '' | 'full' | 'small'

  get linksLabel (): string {
    return this.links === 'small' ? 'Expand links' : 'Shrink links'
  }
}
</script>

<style lang="scss" scoped>
  .phead {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .phead__bar {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr) auto;
    min-width: 0;
    align-items: center;
    gap: 10px 14px;
    min-height: 52px;
    padding-top: 8px;
  }

  .phead__filters {
    min-width: 0;
    min-height: 30px;
  }

  .phead__tools {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 32px;
  }

  @media (max-width: 1023.98px) {
    .phead__bar {
      grid-template-columns: minmax(0, max-content) auto minmax(0, 1fr);
      justify-content: start;
    }

    .phead__filters {
      grid-row: 2;
      grid-column: 1 / -1;
    }
  }

  .phead__title {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    overflow-wrap: anywhere;
    letter-spacing: -0.01em;
  }

  .phead__reserve {
    visibility: hidden;
    display: inline-flex;
    gap: 2px;
    font-size: 13px;
    font-weight: 600;
  }

  .phead .seg,
  .phead__reserve {
    padding: 2px;
    border-radius: 999px;

    button {
      min-height: 28px;
      height: auto;
      padding: 0 12px;
      border-radius: 999px;
    }
  }

  .phead__links {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    min-width: 32px;
    height: 32px;
    justify-content: center;
    padding: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;

    svg {
      width: 17px;
      height: 17px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    &:hover { color: var(--m3d-text); }
  }

  // Where the row is tight the arrows stand alone; the words stay as the button's name.
  @media (max-width: 1279.98px) {
    .phead__links span { display: none; }
  }

  .phead__bt {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border-radius: 999px;
    background: var(--m3d-accent-soft);
    color: var(--m3d-accent);

    &:disabled { opacity: 0.5; cursor: default; }
    .v-icon { color: inherit !important; }
  }

  @media (max-width: 359px) {
    .phead__bar,
    .phead__tools { column-gap: 6px; }

    .phead .seg button,
    .phead__reserve button { padding-inline: 6px; }
  }

  .phead__summary {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .phead__quiet {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }
</style>
