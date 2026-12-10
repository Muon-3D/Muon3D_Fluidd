<template>
  <section
    class="welcome"
    :class="{ 'welcome--phone': phone }"
    data-tid="printers-welcome"
  >
    <!-- Right 56%, edge to edge and top to bottom, behind the top bar (frame 2.11, #f211-art).
         A scene can replace the still later: this is the slot. -->
    <div
      id="f211-art"
      class="welcome__art"
      data-tid="welcome-art"
      aria-hidden="true"
    >
      <img
        class="welcome__still"
        :src="art"
        alt=""
        width="1600"
        height="1067"
        decoding="async"
      >
    </div>

    <div class="welcome__col">
      <p
        class="welcome__eyebrow"
        data-tid="welcome-eyebrow"
      >
        First run
      </p>
      <h1
        class="welcome__title"
        data-tid="page-title"
      >
        Your first print hangs from here.
      </h1>
      <p class="welcome__lead">
        Control finds M1 printers on this network by itself. No account needed.
      </p>

      <section
        class="welcome__panel"
        data-tid="welcome-discovery"
      >
        <div class="welcome__panel-head">
          <span
            class="welcome__radar"
            aria-hidden="true"
          ><frame-icon name="radar" /></span>
          <div class="welcome__panel-text">
            <span
              class="welcome__panel-title"
              aria-live="polite"
            >{{ searching ? 'Looking for M1 printers on this network…' : 'Nothing found on this network yet.' }}</span>
            <span
              class="welcome__panel-meta mono"
              data-tid="welcome-mdns"
            ><span aria-live="polite">mDNS · {{ found.length }} found</span> · {{ elapsed }} s<template v-if="network"> · {{ network }}</template></span>
          </div>
          <button
            v-if="!found.length"
            type="button"
            class="welcome__again"
            data-tid="search-again"
            :disabled="searching || scanning"
            @click="searchAgain"
          >
            Search again
          </button>
        </div>

        <ul
          v-if="found.length"
          class="welcome__found"
        >
          <li
            v-for="tile in found"
            :key="tile.key"
            class="welcome__printer"
            data-tid="welcome-found"
          >
            <span
              class="welcome__thumb"
              aria-hidden="true"
            ><frame-icon name="printer" /></span>
            <div class="welcome__printer-text">
              <span class="welcome__printer-name">{{ tile.name }}</span>
              <span class="welcome__printer-sub">answered {{ ago(tile.key) }}<template v-if="tile.entry.host"> · {{ tile.entry.host }}</template></span>
            </div>
            <span
              v-if="tile.entry.lan || tile.entry.host"
              class="welcome__badge"
              data-tid="welcome-wifi"
            >
              <frame-icon
                name="wifi"
                small
              />Wi-Fi
            </span>
            <button
              type="button"
              class="cbtn cbtn--primary welcome__add"
              data-tid="welcome-add"
              :aria-label="`Add ${tile.name}`"
              @click="$emit('add', tile)"
            >
              Add
            </button>
          </li>
        </ul>
        <!-- What the page can open as it is, in the standard found list of the printers page. -->
        <slot name="found-list" />
        <scan-results />
      </section>

      <slot name="hint" />

      <div class="welcome__pills">
        <button
          type="button"
          class="welcome__pill"
          data-tid="enter-address"
          @click="$emit('address')"
        >
          <frame-icon
            name="globe"
            small
          />Add by address
        </button>
        <button
          v-if="bluetoothSearch"
          type="button"
          class="welcome__pill"
          data-tid="look-nearby"
          @click="$emit('look-nearby')"
        >
          <frame-icon
            name="bluetooth"
            small
          />Use Bluetooth (Nearby)
        </button>
        <router-link
          v-if="newPrinterPath"
          :to="newPrinterPath"
          class="welcome__pill"
          data-tid="set-up-new-printer"
        >
          <frame-icon
            name="plus"
            small
          />Set up a new printer
        </router-link>
        <button
          v-else
          type="button"
          class="welcome__pill"
          data-tid="set-up-new-printer"
          :aria-expanded="hotspotHint"
          @click="hotspotHint = !hotspotHint"
        >
          <frame-icon
            name="plus"
            small
          />Set up a new printer
        </button>
      </div>

      <p
        v-if="hotspotHint && !newPrinterPath"
        class="welcome__note"
        data-tid="set-up-hint"
      >
        Turn it on. It makes a Wi-Fi called <span class="mono">Muon-</span> and its name. Join that Wi-Fi and setup opens.
      </p>
      <p
        v-if="!bluetoothSearch || bluetoothOff"
        class="welcome__note"
        :data-tid="bluetoothSearch ? 'bluetooth-off' : 'bluetooth-unavailable'"
      >
        <bluetooth-why-text :why="bluetoothWhy" />
      </p>

      <!-- TODO(#613): the "Don't see your printer?" link (DontSeePrinterLink.vue) goes in this slot. -->
      <div class="welcome__dont-see">
        <slot name="dont-see" />
      </div>

      <p
        v-if="!signedIn"
        class="welcome__signin"
        data-tid="welcome-signin-note"
      >
        Printers on other networks appear when you sign in ·
        <button
          type="button"
          class="welcome__link"
          data-tid="sign-in"
          @click="$emit('sign-in')"
        >
          Sign in
        </button>
      </p>
      <p
        v-if="blockedByPage"
        class="welcome__note"
        data-tid="blocked-by-page"
      >
        This browser won't let this page reach printers by their IP address, because the page was opened by
        name. Add a printer by its name instead, as shown on its screen, such as muon-walnut-8987.
      </p>
    </div>
  </section>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import BluetoothWhyText from './BluetoothWhyText.vue'
import ScanResults from './ScanResults.vue'
import type { BluetoothWhy } from '@/services/muon-ble/unavailable'
import type { PrinterTile } from '@/services/printers-page/model'

const ART = new URL('../../assets/m1/first-run.webp', import.meta.url).href

/**
 * The first run (storyboard v3, frame 2.11): the headline, a live discovery
 * panel where printers appear as they answer mDNS (each with a Wi-Fi badge and
 * Add), the quieter ways in, the sign-in note, and the M1 still filling the
 * right 56% of the page. On a phone it is one column with the still above.
 */
@Component({ components: { BluetoothWhyText, ScanResults } })
export default class PrintersWelcome extends Vue {
  readonly art = ART

  @Prop({ type: Boolean })
  readonly signedIn?: boolean

  @Prop({ type: Boolean })
  readonly searching?: boolean

  @Prop({ type: String, default: '' })
  readonly network!: string

  /** Printers found on this network that are not yours yet, as they answer. */
  @Prop({ type: Array, default: () => [] })
  readonly found!: PrinterTile[]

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
  readonly phone?: boolean

  /** A scan is running (KAN-5409): Search again runs every source, so it waits. */
  @Prop({ type: Boolean })
  readonly scanning?: boolean

  hotspotHint = false
  /** Seconds since the search began, for "mDNS · 2 found · 4 s". */
  elapsed = 0
  private now = Date.now()
  private startedAt = Date.now()
  private firstSeen: Record<string, number> = {}
  private timer: ReturnType<typeof setInterval> | null = null

  /** A new printer found: set it up on its own page (#676's route, linked by path). */
  get newPrinterPath (): string | null {
    const tile = this.found.find(t => t.entry.row?.action === 'set-up' && t.suffix)
    return tile ? `/printers/new/${encodeURIComponent((tile.suffix as string).toLowerCase())}` : null
  }

  /** Search again: the clock starts over, and every source is searched. */
  searchAgain () {
    this.startedAt = Date.now()
    this.elapsed = 0
    this.$emit('scan')
  }

  ago (key: string): string {
    const s = Math.max(0, Math.floor((this.now - (this.firstSeen[key] ?? this.now)) / 1000))
    return s < 2 ? 'just now' : `${s} s ago`
  }

  @Watch('found', { immediate: true })
  onFound (found: PrinterTile[]) {
    for (const t of found) {
      if (!(t.key in this.firstSeen)) this.$set(this.firstSeen, t.key, Date.now())
    }
  }

  mounted () {
    this.timer = setInterval(() => {
      this.now = Date.now()
      if (this.searching) this.elapsed = Math.floor((this.now - this.startedAt) / 1000)
    }, 1000)
  }

  beforeDestroy () {
    if (this.timer) clearInterval(this.timer)
  }
}
</script>

<style lang="scss" scoped>
  .welcome {
    position: relative;
    min-height: calc(100vh - 120px);
  }

  // Edge to edge and top to bottom of the screen; the bar keeps its own background.
  .welcome__art {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 0;
    width: 56%;
    pointer-events: none;
  }

  .welcome__still {
    display: block;
    width: 100%;
    height: 100%;
    // The frame shows the whole printer, centred in the column (the PNG wins over the caption's cover).
    object-fit: contain;
    object-position: center;
  }

  .welcome__col {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 44%;
    max-width: 540px;
    min-width: 360px;
    padding: 40px 0 32px 4px;
  }

  .welcome__eyebrow {
    margin: 0 0 8px;
    color: var(--m3d-accent-text, var(--m3d-accent));
    font-size: 12px;
    font-weight: 600;
  }

  .welcome__title {
    margin: 0;
    font-size: 32px;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.12;
  }

  .welcome__lead {
    margin: 14px 0 24px;
    color: var(--m3d-text-muted);
    font-size: 16px;
    line-height: 1.45;
  }

  .welcome__panel {
    width: 100%;
    margin-bottom: 20px;
  }

  .welcome__panel-head {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 8px 0 14px;
  }

  .welcome__radar {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    color: var(--m3d-accent-text, var(--m3d-accent));
  }

  .welcome__panel-text {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .welcome__panel-title {
    font-size: 15px;
    font-weight: 600;
  }

  .welcome__panel-meta {
    color: var(--m3d-text-muted);
    font-size: 12px;
  }

  .welcome__again,
  .welcome__link {
    padding: 0;
    background: none;
    color: var(--m3d-accent-text, var(--m3d-accent));
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }

  .welcome__found {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .welcome__printer {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 0;
    border-top: 1px solid var(--m3d-border);
  }

  .welcome__thumb {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
  }

  .welcome__printer-text {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .welcome__printer-name {
    overflow: hidden;
    font-size: 15px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .welcome__printer-sub {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .welcome__badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 12px;
    font-weight: 600;
  }

  // Colours come from the shared .cbtn--primary (text on teal), not from here.
  .welcome__add {
    min-width: 54px;
    height: 36px;
  }

  .welcome__pills {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 18px;
  }

  .welcome__pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 16px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    box-shadow: inset 0 0 0 1px var(--m3d-border);
    color: var(--m3d-text);
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;

  }

  .welcome__note {
    margin: 0 0 14px;
    color: var(--m3d-text-muted);
    font-size: 13px;
    line-height: 1.45;
  }

  .welcome__dont-see {
    margin-bottom: 18px;
  }

  .welcome__signin {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  // One column on a phone: the still sits above the copy, short, not behind it.
  .welcome--phone {
    min-height: 0;

    .welcome__art {
      position: static;
      width: 100%;
      height: 220px;
      margin-bottom: 8px;
    }

    .welcome__still {
      object-fit: contain;
    }

    .welcome__col {
      width: 100%;
      max-width: none;
      min-width: 0;
      padding: 8px 0 24px;
    }

    .welcome__title {
      font-size: 26px;
    }
  }
</style>
