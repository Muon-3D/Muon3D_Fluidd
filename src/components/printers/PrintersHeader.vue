<template>
  <header class="phead">
    <div class="phead__bar">
      <h1
        class="phead__title"
        data-tid="page-title"
      >
        All printers
      </h1>
      <div
        v-if="showView"
        class="seg"
        role="group"
        aria-label="View"
      >
        <button
          type="button"
          :class="{ on: view === 'cards' }"
          :aria-pressed="view === 'cards' ? 'true' : 'false'"
          data-tid="view-grid"
          @click="$emit('update:view', 'cards')"
        >
          Grid
        </button>
        <button
          type="button"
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
        type="button"
        class="btn btn--sm"
        data-tid="scan-printers"
        :disabled="scanning"
        @click="$emit('scan')"
      >
        <frame-icon
          name="search"
          small
        />
        {{ scanning ? 'Scanning…' : 'Scan for printers' }}
      </button>
      <p
        class="phead__summary"
        data-tid="printers-summary"
      >
        {{ summary }}
      </p>
      <div class="phead__right">
        <label
          v-if="showSearch"
          class="phead__search"
        >
          <frame-icon
            name="search"
            small
          />
          <input
            type="search"
            :value="search"
            placeholder="Search printers"
            aria-label="Search printers"
            data-tid="printers-search"
            @input="onInput"
          >
        </label>
        <button
          type="button"
          class="btn btn--sm btn--primary"
          data-tid="add-printer"
          @click="$emit('add')"
        >
          <frame-icon
            name="plus"
            small
          />
          Add printer
        </button>
      </div>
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

/**
 * The page header (v3 section 2): one toolbar row (storyboard 2.1): the title,
 * Grid / List and the Bluetooth icon on the left, then Scan and a muted summary,
 * search and the one primary, Add printer, on the right (KAN-9882).
 */
@Component({ components: { BluetoothWhyText } })
export default class PrintersHeader extends Vue {
  @Prop({ type: String, default: '' })
  readonly summary!: string

  @Prop({ type: String, default: '' })
  readonly search!: string

  @Prop({ type: String, default: 'cards' })
  readonly view!: 'cards' | 'list'

  @Prop({ type: Boolean })
  readonly showSearch?: boolean

  @Prop({ type: Boolean })
  readonly showView?: boolean

  @Prop({ type: Boolean })
  readonly connecting!: boolean

  /** Web Bluetooth is here (Chromium, secure context). */
  @Prop({ type: Boolean })
  readonly bluetoothSearch?: boolean

  @Prop({ type: Boolean })
  readonly bluetoothOff?: boolean

  /** A scan is running (KAN-5409). */
  @Prop({ type: Boolean })
  readonly scanning?: boolean

  /** Why Bluetooth cannot be used here, said plainly. */
  @Prop({ type: Object, default: null })
  readonly bluetoothWhy!: BluetoothWhy | null

  onInput (event: Event) {
    this.$emit('update:search', (event.target as HTMLInputElement).value)
  }
}
</script>

<style lang="scss" scoped>
  // Storyboard 2.1 toolbar: one 52 px row, items centred on the title, 14 px apart:
  // title, Grid / List, the Bluetooth icon; the rest of the row is ours, at the right.
  .phead {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .phead__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 14px;
    min-height: 52px;
    padding-top: 8px;
  }

  .phead__title {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    line-height: 24px;
    letter-spacing: -0.01em;
  }

  .phead .seg {
    padding: 2px;
    border-radius: 999px;

    button {
      height: 28px;
      padding: 0 12px;
      border-radius: 999px;
    }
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

  .phead__summary {
    flex: 1 1 0;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--m3d-text-muted);
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .phead__right {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-left: auto;
  }

  .phead__quiet {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .phead__search {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 240px;
    height: 32px;
    padding: 0 14px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);

    input {
      flex: 1 1 auto;
      min-width: 0;
      outline: none;
      background: transparent;
      color: var(--m3d-text);
      font-size: 13px;
    }
  }

  // Phone: search goes (the mockup); the summary goes with it, and Add takes the full row under the toolbar.
  @media (max-width: 699px) {
    .phead__search,
    .phead__summary { display: none; }
    .phead__right { width: 100%; margin-left: 0; }
    .phead__right .btn { flex: 1 1 auto; }
  }
</style>
