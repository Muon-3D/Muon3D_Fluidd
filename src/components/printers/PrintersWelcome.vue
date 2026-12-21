<template>
  <section
    class="welcome"
    data-tid="printers-welcome"
  >
    <div class="welcome__intro">
      <span class="caps">First run</span>
      <h1 data-tid="page-title">
        Your first print hangs from here.
      </h1>
      <p>Control finds M1 printers on this network by itself. No account needed.</p>
      <div class="welcome__panel">
        <div class="welcome__search">
          <frame-icon name="radar" />
          <div role="status">
            <b>{{ searching ? 'Looking for M1 printers on this network…' : 'Printers on this network' }}</b>
            <div class="mono">
              {{ network ? network + ' · ' : '' }}{{ count }} found
            </div>
          </div>
          <button
            type="button"
            class="btn btn--sm"
            :disabled="searching"
            data-tid="search-again"
            @click="$emit('rescan')"
          >
            Search again
          </button>
        </div>
        <slot name="results" />
        <scan-results />
        <slot
          v-if="!count"
          name="hint"
        />
      </div>
      <div class="welcome__actions">
        <button
          type="button"
          class="btn btn--sm"
          data-tid="enter-address"
          @click="$emit('address')"
        >
          <frame-icon
            name="addr"
            small
          />Add by address
        </button>
        <button
          v-if="bluetoothSearch"
          type="button"
          class="btn btn--sm"
          data-tid="look-nearby"
          :disabled="connecting"
          @click="$emit('look-nearby')"
        >
          <frame-icon
            name="bt"
            small
          />{{ bluetoothOff ? 'Turn on Bluetooth search' : 'Use Bluetooth (Nearby)' }}
        </button>
        <button
          type="button"
          class="btn btn--sm"
          data-tid="add-first-printer"
          @click="$emit('setup')"
        >
          <frame-icon
            name="newp"
            small
          />Set up a new printer
        </button>
        <button
          type="button"
          class="btn btn--sm"
          data-tid="scan-printers"
          :disabled="scanning"
          @click="$emit('scan')"
        >
          {{ scanning ? 'Scanning…' : 'Find printers on this network' }}
        </button>
        <button
          v-if="bluetoothSearch && !bluetoothOff"
          type="button"
          class="btn btn--sm"
          data-tid="connect-bluetooth"
          :disabled="connecting"
          @click="$emit('connect-bluetooth')"
        >
          Connect over Bluetooth
        </button>
      </div>
      <p
        v-if="!bluetoothSearch || bluetoothOff"
        :data-tid="bluetoothSearch ? 'bluetooth-off' : 'bluetooth-unavailable'"
      >
        <bluetooth-why-text :why="bluetoothWhy" />
      </p>
      <button
        type="button"
        class="welcome__find"
        data-tid="find-printer-link"
        @click="$emit('find-printer', $event.currentTarget)"
      >
        Don't see your printer?
      </button>
      <p v-if="!signedIn">
        Printers on other networks appear when you sign in ·
        <button
          type="button"
          class="welcome__signin"
          data-tid="sign-in"
          @click="$emit('sign-in')"
        >
          Sign in
        </button>
      </p>
      <p
        v-if="blockedByPage"
        class="note"
        data-tid="blocked-by-page"
      >
        This browser won't let this page reach printers by their IP address, because the page was opened by
        name. Add a printer by its name instead, as shown on its screen, such as muon-walnut-8987.
      </p>
    </div>
    <img
      class="welcome__picture"
      src="@/assets/m1/first-run.webp"
      alt="An M1 printer with its build plate raised"
    >
  </section>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import BluetoothWhyText from './BluetoothWhyText.vue'
import ScanResults from './ScanResults.vue'
import type { BluetoothWhy } from '@/services/muon-ble/unavailable'

@Component({ components: { BluetoothWhyText, ScanResults } })
export default class PrintersWelcome extends Vue {
  @Prop({ type: Number, default: 0 })
  readonly count!: number

  @Prop({ type: Boolean })
  readonly signedIn?: boolean

  @Prop({ type: Boolean })
  readonly searching?: boolean

  @Prop({ type: String, default: '' })
  readonly network!: string

  @Prop({ type: Boolean })
  readonly bluetoothSearch?: boolean

  @Prop({ type: Boolean })
  readonly bluetoothOff?: boolean

  /** Why Bluetooth cannot be used here, said plainly. */
  @Prop({ type: Object, default: null })
  readonly bluetoothWhy!: BluetoothWhy | null

  @Prop({ type: Boolean })
  readonly blockedByPage?: boolean

  /** A scan is running (KAN-5409). */
  @Prop({ type: Boolean })
  readonly scanning?: boolean

  @Prop({ type: Boolean })
  readonly connecting!: boolean
}
</script>

<style lang="scss" scoped>
  .welcome {
    display: grid;
    grid-template-columns: minmax(0, 44%) minmax(0, 1fr);
    min-height: calc(100vh - 200px);
  }

  .welcome__intro {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 16px;
    min-width: 0;
    padding: 48px 24px 0 40px;

    h1 {
      margin: 0;
      font: 400 32px/40px var(--m3d-font-display);
    }

    > p {
      margin: -4px 0 4px;
      color: var(--m3d-text-muted);
      font-size: 15px;
      line-height: 22px;
    }
  }

  .welcome__picture {
    width: 100%;
    height: 100%;
    min-height: 0;
    object-fit: cover;
    object-position: 88% 50%;
  }

  .welcome__panel {
    width: 100%;
    border-radius: 22px;
    padding: 4px 14px 6px;
    background: var(--m3d-surface);
  }

  .welcome__search {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 0 10px;
    font-size: 14px;

    > div { flex: 1; }
    .mono { color: var(--m3d-text-muted); font-size: 11px; }
  }

  .welcome__actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .welcome__find { color: var(--m3d-text-muted); font-weight: 500; text-decoration: underline; }
  .welcome__signin { color: var(--m3d-accent); }

  @media (min-width: 860px) {
    .welcome__picture {
      position: fixed;
      top: 0;
      right: 0;
      width: 56vw;
      height: 100vh;
      pointer-events: none;
    }
  }

  @media (max-width: 859px) {
    .welcome { grid-template-columns: minmax(0, 1fr); }
    .welcome__intro { padding: 0; }
    .welcome__picture { height: 240px; object-fit: contain; object-position: center; }
    .welcome__search { flex-wrap: wrap; }
  }
</style>
