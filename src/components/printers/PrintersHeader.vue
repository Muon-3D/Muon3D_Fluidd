<template>
  <header class="phead">
    <div class="phead__bar">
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
        aria-label="Find nearby printers"
        title="Find nearby printers"
        :disabled="bluetoothOff"
        @click="$emit('connect-bluetooth')"
      >
        <v-icon small>
          $bluetooth
        </v-icon>
      </button>
      <v-menu
        v-else
        v-model="helpOpen"
        offset-y
        max-width="280"
      >
        <template #activator="{ on, attrs }">
          <button
            type="button"
            class="phead__bt"
            data-tid="bluetooth-help"
            aria-label="Find nearby printers"
            title="Find nearby printers"
            v-bind="attrs"
            v-on="on"
          >
            <v-icon small>
              $bluetooth
            </v-icon>
          </button>
        </template>
        <v-card class="pa-4">
          <p data-tid="bluetooth-needs-chrome">
            <bluetooth-why-text :why="bluetoothWhy" />
          </p>
          <a
            :href="appUrl"
            target="_blank"
            rel="noopener noreferrer"
          >Get the app</a>
          <button
            type="button"
            class="ml-4"
            @click="helpOpen = false"
          >
            Close
          </button>
        </v-card>
      </v-menu>
      <button
        v-if="printerServed"
        type="button"
        class="cbtn"
        data-tid="add-printer"
        @click="$emit('add')"
      >
        Add printer
      </button>
    </div>
  </header>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { appLinkFor } from '@/services/suite/products'
import BluetoothWhyText from './BluetoothWhyText.vue'
import type { BluetoothWhy } from '@/services/muon-ble/unavailable'

@Component({ components: { BluetoothWhyText } })
export default class PrintersHeader extends Vue {
  helpOpen = false
  appUrl = appLinkFor(navigator.userAgent)

  @Prop({ type: Boolean })
  readonly printerServed?: boolean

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
}
</script>

<style lang="scss" scoped>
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

</style>
