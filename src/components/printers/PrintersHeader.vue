<template>
  <header class="phead">
    <div class="phead__titles">
      <h1
        class="phead__title"
        data-tid="page-title"
      >
        All printers
      </h1>
      <p
        class="phead__summary"
        data-tid="printers-summary"
      >
        {{ summary }}
      </p>
    </div>
    <div class="phead__bar">
      <div class="phead__left">
        <button
          v-if="bluetoothSearch"
          type="button"
          class="btn btn--primary btn--icon"
          data-tid="connect-bluetooth"
          aria-label="Connect over Bluetooth"
          title="Connect over Bluetooth"
          :disabled="bluetoothOff"
          @click="$emit('connect-bluetooth')"
        >
          <v-icon small>
            $bluetooth
          </v-icon>
        </button>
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
          type="button"
          class="btn"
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
      </div>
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
          class="btn btn--primary"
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
 * The page header (v3 section 2): the title, one muted line saying what is
 * here, then the toolbar: Bluetooth, Grid / List and Scan on the left,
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
  .phead {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .phead__titles {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .phead__title {
    margin: 0;
    font-size: 28px;
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: -0.015em;
  }

  .phead__summary {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .phead__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
  }

  .phead__left,
  .phead__right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .phead__right { margin-left: auto; }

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
    height: 40px;
    padding: 0 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);

    input {
      flex: 1 1 auto;
      min-width: 0;
      outline: none;
      background: transparent;
      color: var(--m3d-text);
      font-size: 14px;
    }
  }

  // The Bluetooth button is the icon alone (KAN-2530): a square, not a labelled button.
  .phead .btn--icon {
    width: 40px;
    min-width: 40px;
    padding: 0;
    justify-content: center;
  }

  // Phone: search goes (the mockup); the left group keeps its row and Add takes the full row under it.
  @media (max-width: 699px) {
    .phead__search { display: none; }
    .phead__left,
    .phead__right { width: 100%; }
    .phead__right .btn { flex: 1 1 auto; }
  }
</style>
