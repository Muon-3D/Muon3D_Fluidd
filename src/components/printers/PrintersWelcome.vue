<template>
  <section
    class="welcome"
    data-tid="printers-welcome"
  >
    <div
      class="welcome__art"
      data-tid="welcome-lattice"
      aria-hidden="true"
    >
      <svg
        class="welcome__lattice"
        viewBox="0 0 640 148"
        preserveAspectRatio="xMidYMin slice"
        fill="none"
      >
        <line
          x1="0"
          y1="0.5"
          x2="640"
          y2="0.5"
          class="welcome__plate"
        />
        <polyline
          v-for="(pts, i) in latticeLines"
          :key="i"
          :points="pts"
          class="welcome__thread"
        />
      </svg>
    </div>
    <h1
      class="welcome__title"
      data-tid="page-title"
    >
      No printers yet
    </h1>
    <p class="welcome__lead">
      Add your first printer, or keep this page open while your printer starts: it appears here by itself.
    </p>

    <div class="welcome__actions">
      <button
        type="button"
        class="btn btn--primary"
        data-tid="add-first-printer"
        @click="$emit('address')"
      >
        Add your first printer
      </button>
      <button
        v-if="bluetoothSearch && !bluetoothOff"
        type="button"
        class="btn"
        data-tid="connect-bluetooth"
        :disabled="connecting"
        @click="$emit('connect-bluetooth')"
      >
        Connect over Bluetooth
      </button>
    </div>

    <div class="welcome__search">
      <v-progress-circular
        v-if="searching"
        indeterminate
        size="16"
        width="2"
      />
      <frame-icon
        v-else
        name="wifi"
        small
      />
      <span class="welcome__search-text">
        {{ searching ? 'Looking on this network…' : unfinished || 'Nothing found on this network yet.' }}
        <span
          v-if="networkLabel"
          class="dim"
        > {{ networkLabel }}</span>
      </span>
      <button
        type="button"
        class="btn btn--sm"
        :disabled="searching"
        data-tid="search-again"
        @click="$emit('rescan')"
      >
        {{ whole ? 'Search the whole network' : 'Search again' }}
      </button>
    </div>

    <slot name="hint" />

    <p class="welcome__find">
      <button
        type="button"
        class="welcome__find-link"
        data-tid="find-printer-link"
        @click="$emit('find-printer', $event.currentTarget)"
      >
        Don't see your printer?
      </button>
    </p>

    <div class="rows welcome__ways">
      <div class="row">
        <span class="row__icon row__icon--accent"><frame-icon name="plus" /></span>
        <div class="row__text">
          <span class="row__title">Set up a new printer</span>
          <span class="row__sub welcome__wrap">
            Turn it on. It makes a Wi-Fi called <span class="mono">Muon-</span> and its name. Join that Wi-Fi and
            setup opens.<template v-if="bluetoothSearch"> Or find it nearby over Bluetooth.</template>
          </span>
        </div>
        <button
          v-if="bluetoothSearch"
          type="button"
          class="btn btn--primary btn--sm"
          data-tid="look-nearby"
          :disabled="connecting"
          @click="$emit('look-nearby')"
        >
          {{ bluetoothOff ? 'Turn on Bluetooth search' : 'Look nearby' }}
        </button>
      </div>
      <p
        v-if="!bluetoothSearch"
        class="welcome__bt-note"
        data-tid="bluetooth-unavailable"
      >
        <bluetooth-why-text :why="bluetoothWhy" />
      </p>
      <p
        v-else-if="bluetoothOff"
        class="welcome__bt-note"
        data-tid="bluetooth-off"
      >
        <bluetooth-why-text :why="bluetoothWhy" />
      </p>
      <div class="row">
        <span class="row__icon"><frame-icon name="search" /></span>
        <div class="row__text">
          <span class="row__title">Add one by its address</span>
          <span class="row__sub welcome__wrap">It is on the printer's screen, such as muon-boxwood-367a.local or 192.168.1.20.</span>
        </div>
        <button
          type="button"
          class="btn btn--sm"
          data-tid="enter-address"
          @click="$emit('address')"
        >
          Add by address
        </button>
      </div>
      <div
        v-if="!signedIn"
        class="row"
      >
        <span class="row__icon"><frame-icon name="cloud" /></span>
        <div class="row__text">
          <span class="row__title">Sign in to reach your printers from anywhere</span>
          <span class="row__sub welcome__wrap">Optional. You don't need an account to print on this network.</span>
        </div>
        <button
          type="button"
          class="btn btn--sm"
          data-tid="sign-in"
          @click="$emit('sign-in')"
        >
          Sign in
        </button>
      </div>
    </div>
    <p
      v-if="blockedByPage"
      class="note"
      data-tid="blocked-by-page"
    >
      This browser won't let this page reach printers by their IP address, because the page was opened by
      name. Add a printer by its name instead, as shown on its screen, such as muon-walnut-8987.
    </p>
  </section>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import BluetoothWhyText from './BluetoothWhyText.vue'
import type { BluetoothWhy } from '@/services/muon-ble/unavailable'
import { specificScanNetwork } from '@/services/muon-cloud/scan-network'

/**
 * Deterministic triangular lattice of hanging threads anchored to the top plate
 * line (V3-SPEC §0.1, §0.3, §1.6). Pure stencil lines, no fills or gradients.
 */
function buildLatticeLines (): string[] {
  const lines: string[] = []
  const count = 32
  const width = 640
  const stepX = width / (count + 1)
  const stepY = 24
  for (let i = 0; i < count; i++) {
    const baseX = (i + 1) * stepX
    const hops = 2 + ((i * 7 + 3) % 5)
    let x = baseX
    let y = 0
    const pts: string[] = [`${x.toFixed(1)},0`]
    for (let h = 1; h <= hops; h++) {
      const dir = ((i + h) % 2 === 0 ? 1 : -1) * (stepX * 0.45)
      x = Math.max(8, Math.min(width - 8, x + dir))
      y = Math.min(138, h * stepY)
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
    }
    lines.push(pts.join(' '))
  }
  return lines
}

const LATTICE_LINES = buildLatticeLines()

/**
 * The empty state (V3-SPEC §1.6): the art panel's lattice hanging from the
 * plate line, "Add your first printer", and
 * the ways to reach a printer.
 */
@Component({ components: { BluetoothWhyText } })
export default class PrintersWelcome extends Vue {
  readonly latticeLines = LATTICE_LINES
  @Prop({ type: Boolean })
  readonly signedIn?: boolean

  @Prop({ type: Boolean })
  readonly searching?: boolean

  @Prop({ type: String, default: '' })
  readonly network!: string

  /** Said instead of "nothing found" where the last search was not through. */
  @Prop({ type: String, default: '' })
  readonly unfinished!: string

  /** Pressing goes through the whole network (a page a printer serves), not only the service's list. */
  @Prop({ type: Boolean })
  readonly whole?: boolean

  @Prop({ type: Boolean })
  readonly bluetoothSearch?: boolean

  @Prop({ type: Boolean })
  readonly bluetoothOff?: boolean

  /** Why Bluetooth cannot be used here, said plainly. */
  @Prop({ type: Object, default: null })
  readonly bluetoothWhy!: BluetoothWhy | null

  @Prop({ type: Boolean })
  readonly blockedByPage?: boolean

  @Prop({ type: Boolean })
  readonly connecting!: boolean

  get networkLabel (): string {
    return specificScanNetwork(this.network)
  }
}
</script>

<style lang="scss" scoped>
  .welcome {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    max-width: 640px;
    margin: 0 auto;
    padding-top: 16px;
    text-align: center;
  }

  // Inverse customer-register art panel (§0.1): light paper in dark mode, dark ink in light mode.
  .welcome__art {
    width: 100%;
    height: 148px;
    overflow: hidden;
    border-radius: 14px;
    background: #eef3f2;
    color: #1e7f79;
  }

  .theme--light .welcome__art {
    background: #0d1716;
    color: #80d6d1;
  }

  .welcome__lattice {
    display: block;
    width: 100%;
    height: 100%;
  }

  .welcome__plate {
    stroke: currentColor;
    stroke-width: 1;
    stroke-opacity: 0.6;
  }

  .welcome__thread {
    stroke: currentColor;
    stroke-width: 1;
    stroke-opacity: 0.55;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .welcome__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }

  .welcome__title {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
  }

  .welcome__lead {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 15px;
  }

  .welcome__search {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    text-align: left;
  }

  .welcome__search-text {
    flex: 1 1 0;
    min-width: 0;
    color: var(--m3d-text);
    font-size: 14px;
  }

  .welcome__ways {
    width: 100%;
    text-align: left;

    .row {
      flex-wrap: wrap;

      .row__text { flex: 1 1 140px; }
      .row__title { white-space: normal; }
    }

    .btn--sm {
      height: auto;
      min-height: 32px;
      padding-top: 4px;
      padding-bottom: 4px;
    }
  }

  .welcome__wrap {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .welcome__find {
    margin: 0;
    padding: 0 14px;
  }
  .welcome__find-link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--m3d-text-muted);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-decoration: underline;
    cursor: pointer;
  }
  .welcome__bt-note {
    margin: 0;
    padding: 10px 16px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }
</style>
