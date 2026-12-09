<template>
  <header class="phead">
    <h1
      class="phead__title"
      data-tid="page-title"
    >
      Printers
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
    <div class="phead__bt">
      <button
        type="button"
        class="phead__bt-btn"
        data-tid="connect-bluetooth"
        aria-label="Find nearby printers"
        title="Find nearby printers"
        :aria-expanded="bluetoothSearch ? undefined : unavailableOpen ? 'true' : 'false'"
        :disabled="bluetoothSearch && bluetoothOff"
        @click="onBluetooth"
      >
        <v-icon small>
          $bluetooth
        </v-icon>
      </button>
      <div
        v-if="unavailableOpen && !bluetoothSearch"
        class="phead__pop"
        role="dialog"
        aria-label="Bluetooth isn't available"
        data-tid="bluetooth-note"
        @keydown.esc="unavailableOpen = false"
      >
        <b>{{ unavailableTitle }}</b>
        <p>
          <template v-if="genericWhy">
            Use Chrome or Edge on a computer or Android, or the Muon3D app on iPhone.
          </template>
          <bluetooth-why-text
            v-else
            :why="bluetoothWhy"
          />
        </p>
        <div class="phead__pop-actions">
          <a
            class="btn btn--primary"
            :href="appHref"
            target="_blank"
            rel="noopener"
            data-tid="bluetooth-get-app"
          >Get the app</a>
          <button
            type="button"
            class="btn"
            data-tid="bluetooth-note-close"
            @click="unavailableOpen = false"
          >
            Close
          </button>
        </div>
      </div>
    </div>
    <button
      type="button"
      class="btn btn--primary phead__add"
      data-tid="add-printer"
      @click="$emit('add')"
    >
      <frame-icon
        name="plus"
        small
      />
      Add printer
    </button>
  </header>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import BluetoothWhyText from './BluetoothWhyText.vue'
import { appLinkFor } from '@/services/suite/products'
import type { BluetoothWhy } from '@/services/muon-ble/unavailable'

/**
 * The page header (storyboard v3, frame 2.1): the title, Grid / List and the
 * Bluetooth icon button right of them. Where Web Bluetooth is missing the
 * button opens a short note with Get the app and Close (frame 2.19').
 */
@Component({ components: { BluetoothWhyText } })
export default class PrintersHeader extends Vue {
  @Prop({ type: String, default: 'cards' })
  readonly view!: 'cards' | 'list'

  @Prop({ type: Boolean })
  readonly showView?: boolean

  /** Web Bluetooth is here (Chromium, secure context). */
  @Prop({ type: Boolean })
  readonly bluetoothSearch?: boolean

  @Prop({ type: Boolean })
  readonly bluetoothOff?: boolean

  /** Why Bluetooth cannot be used here, said plainly. */
  @Prop({ type: Object, default: null })
  readonly bluetoothWhy!: BluetoothWhy | null

  unavailableOpen = false

  /** The browser itself cannot do Bluetooth (the frame's wording); other causes say their own fix. */
  get genericWhy () {
    const kind = this.bluetoothWhy?.kind
    return !kind || kind === 'unsupported' || kind === 'ios'
  }

  get unavailableTitle () {
    return this.genericWhy ? "Bluetooth isn't available in this browser" : "Bluetooth isn't available here"
  }

  get appHref () {
    return appLinkFor(navigator.userAgent)
  }

  onBluetooth () {
    if (this.bluetoothSearch) this.$emit('connect-bluetooth')
    else this.unavailableOpen = !this.unavailableOpen
  }
}
</script>

<style lang="scss" scoped>
  .phead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .phead__title {
    margin: 0 6px 0 0;
    font-size: 22px;
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: -0.015em;
  }

  .phead__bt { position: relative; }

  // The Bluetooth button is the icon alone: a round button, no label.
  .phead__bt-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-accent);

    &:disabled { opacity: 0.5; }
    &:focus-visible { outline: 2px solid var(--m3d-focus-ring); outline-offset: 2px; }
  }

  .phead__pop {
    position: absolute;
    z-index: 20;
    top: calc(100% + 8px);
    left: 0;
    display: grid;
    gap: 8px;
    width: min(340px, calc(100vw - 32px));
    padding: 14px;
    border-radius: var(--m3d-radius-md);
    background: var(--m3d-surface-2);
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.35);

    p {
      margin: 0;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .phead__pop-actions {
    display: flex;
    gap: 8px;

    .btn { flex: 1 1 0; justify-content: center; }
  }

  // Add printer sits at the far end until its replacement entry lands (KAN-8042).
  .phead__add { margin-left: auto; }
</style>
