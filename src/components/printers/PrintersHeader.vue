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
    <button
      v-if="!hideScan"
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
    <div
      ref="bt"
      class="phead__bt"
      @focusout="onFocusOut"
    >
      <button
        ref="btn"
        type="button"
        class="btn btn--primary btn--icon phead__bt-btn"
        data-tid="connect-bluetooth"
        aria-label="Find nearby printers"
        title="Find nearby printers"
        :aria-expanded="bluetoothSearch ? undefined : unavailableOpen ? 'true' : 'false'"
        :aria-controls="bluetoothSearch ? undefined : NOTE_ID"
        :disabled="bluetoothSearch && bluetoothOff"
        @click="onBluetooth"
      >
        <v-icon small>
          $bluetooth
        </v-icon>
      </button>
      <div
        v-if="unavailableOpen && !bluetoothSearch"
        :id="NOTE_ID"
        ref="note"
        tabindex="-1"
        class="phead__pop"
        role="dialog"
        aria-label="Bluetooth isn't available"
        data-tid="bluetooth-note"
        @keydown.esc.stop="closeNote"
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
            class="btn"
            :class="{ 'btn--primary': !insecure }"
            :href="appHref"
            target="_blank"
            rel="noopener"
            data-tid="bluetooth-get-app"
          >Get the app</a>
          <button
            type="button"
            class="btn"
            data-tid="bluetooth-note-close"
            @click="closeNote"
          >
            Close
          </button>
        </div>
      </div>
    </div>
    <button
      v-if="!hideAdd"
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
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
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

  /** A scan is running (KAN-5409). */
  @Prop({ type: Boolean })
  readonly scanning?: boolean

  /** Control's own (v3) page scans from Find printer (frames 2.1c, 2.14); a printer-served page keeps this button. */
  @Prop({ type: Boolean })
  readonly hideScan?: boolean

  /** Control's own (v3) page adds a printer from Don't see your printer?; a printer-served page keeps the button. */
  @Prop({ type: Boolean })
  readonly hideAdd?: boolean

  /** Why Bluetooth cannot be used here, said plainly. */
  @Prop({ type: Object, default: null })
  readonly bluetoothWhy!: BluetoothWhy | null

  readonly NOTE_ID = 'phead-bluetooth-note'

  unavailableOpen = false

  /** An insecure page's real fix is the secure-page link in the note; the app is the lesser way out. */
  get insecure () {
    return this.bluetoothWhy?.kind === 'insecure'
  }

  /** Focus moves into the note when it opens; closing it (Close, Esc) hands focus back to the icon. */
  @Watch('unavailableOpen')
  onNoteToggle (open: boolean) {
    if (open) {
      document.addEventListener('click', this.onOutsideClick, true)
      this.$nextTick(() => (this.$refs.note as HTMLElement | undefined)?.focus())
    } else {
      document.removeEventListener('click', this.onOutsideClick, true)
    }
  }

  beforeDestroy () {
    document.removeEventListener('click', this.onOutsideClick, true)
  }

  onOutsideClick (event: Event) {
    const inside = this.$refs.bt as HTMLElement | undefined
    if (inside && event.target instanceof Node && !inside.contains(event.target)) this.unavailableOpen = false
  }

  /** Tabbing out of the icon and note closes the note; focus stays where it went. */
  onFocusOut (event: FocusEvent) {
    const inside = this.$refs.bt as HTMLElement | undefined
    const next = event.relatedTarget
    if (this.unavailableOpen && inside && next instanceof Node && !inside.contains(next)) this.unavailableOpen = false
  }

  closeNote () {
    this.unavailableOpen = false
    this.$nextTick(() => (this.$refs.btn as HTMLElement | undefined)?.focus())
  }

  /** The browser itself cannot do Bluetooth (the frame's wording); other causes (an insecure page, iPhone and iPad browsers) say their own line. */
  get genericWhy () {
    const kind = this.bluetoothWhy?.kind
    return !kind || kind === 'unsupported'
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
    position: relative;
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

  // The Bluetooth button is the icon alone: a round button, no label. Its fill and glyph are the primary button's
  // (a dark glyph on the light fill in dark, a white glyph on the deep fill in light: KAN-6104).
  .phead .phead__bt-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    min-width: 36px;
    height: 36px;
    padding: 0;
    border-radius: 999px;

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

  // On a phone the note spans the header instead of hanging off the icon, so it never runs off the screen.
  @media (max-width: 600px) {
    .phead__bt { position: static; }

    .phead__pop {
      left: 0;
      right: 0;
      width: auto;
    }
  }

  // Add printer sits at the far end until its replacement entry lands (KAN-8042).
  .phead__add { margin-left: auto; }
</style>
