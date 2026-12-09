<template>
  <div
    class="new-printer"
    data-tid="new-printer"
  >
    <header class="new-printer__top">
      <span class="muon-wordmark">MUON3D</span>
    </header>

    <main class="new-printer__body">
      <div
        v-if="!started"
        class="new-printer__art"
        data-tid="new-printer-art"
      >
        <small>{{ $t('app.muon.new_printer.serial', { id: serial }) }}</small>
      </div>

      <div class="new-printer__frame">
        <router-link
          to="/"
          class="new-printer__back"
          data-tid="new-printer-back"
        >
          ‹ {{ $t('app.muon.new_printer.back') }}
        </router-link>

        <p
          v-if="mismatch"
          class="new-printer__mismatch"
          role="alert"
          data-tid="new-printer-mismatch"
        >
          {{ $t('app.muon.new_printer.mismatch', { link: serial, printer: knownSuffix.toUpperCase() }) }}
        </p>

        <div
          v-if="autoStarting"
          class="new-printer__starting"
          role="status"
          data-tid="new-printer-starting"
        >
          <p class="new-printer__starting-text">
            {{ $t('app.muon.new_printer.starting') }}
          </p>
          <button
            type="button"
            class="lib-btn"
            data-tid="new-printer-starting-not-now"
            @click="notNow"
          >
            {{ $t('app.muon.new_printer.not_now') }}
          </button>
        </div>

        <template v-else-if="!started">
          <span class="new-printer__eyebrow">{{ $t('app.muon.new_printer.eyebrow') }}</span>
          <h1 class="new-printer__title">
            {{ $t('app.muon.new_printer.title') }}
          </h1>
          <p class="new-printer__sub">
            {{ $t('app.muon.new_printer.sub') }}<span class="new-printer__wide">{{ $t('app.muon.new_printer.sub_of_printer') }}</span>.
          </p>

          <ol
            class="new-printer__card"
            data-tid="new-printer-rows"
          >
            <li
              class="new-printer__row"
              data-tid="new-printer-connection"
            >
              <span class="new-printer__dot is-ok"><frame-icon
                name="check"
                small
              /></span>
              <span>
                {{ connectionTitle }}
                <span
                  v-if="connectionNote"
                  class="new-printer__note"
                >{{ connectionNote }}</span>
              </span>
            </li>
            <li
              v-for="(step, i) in steps"
              :key="step.id"
              class="new-printer__row"
              :data-tid="`new-printer-step-${step.id}`"
            >
              <span class="new-printer__n">{{ i + 1 }}</span>
              <span class="new-printer__dot"><frame-icon
                :name="step.icon"
                small
              /></span>
              <span>
                {{ step.title }}
                <span
                  v-if="step.note"
                  class="new-printer__note"
                  :class="{ 'new-printer__wide': step.wide }"
                >{{ step.note }}<span
                  v-if="step.more"
                  class="new-printer__wide"
                >{{ step.more }}</span></span>
              </span>
            </li>
          </ol>

          <div class="new-printer__actions">
            <button
              v-if="!mismatch"
              type="button"
              class="lib-btn lib-btn--pri"
              data-tid="new-printer-start"
              @click="start"
            >
              {{ $t('app.muon.new_printer.start') }}
            </button>
            <router-link
              to="/"
              class="lib-btn"
              data-tid="new-printer-not-now"
            >
              {{ $t('app.muon.new_printer.not_now') }}
            </router-link>
          </div>
          <p class="new-printer__foot">
            {{ $t('app.muon.new_printer.footer') }}
          </p>
        </template>

        <!-- Step 1 onward: the same walkthrough /setup runs, on the same service. -->
        <div
          v-else
          class="new-printer__walk"
          data-tid="new-printer-walk"
        >
          <setup-wifi-steps :client="client" />
        </div>
      </div>
    </main>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import { setupClient, type SetupClient } from '@/services/muon-setup/client'
import { setupState } from '@/services/muon-setup/state'

/** The identity look is short: a printer that does not answer is not in the way. */
const IDENTITY_TIMEOUT_MS = 3000

interface NewPrinterStep {
  id: 'wifi' | 'name' | 'account';
  icon: string;
  title: string;
  note: string;
  wide?: boolean;
  more?: string;
}

/**
 * Start of set-up for a printer that is not set up yet (KAN-9303, frames
 * 2.22f and 2.22j). A new printer has no printer page, so its address,
 * `/printers/new/{id}` with `id` the identity suffix, opens
 * this first screen of Control's remote set-up. Start set-up goes on to step
 * 1 through the existing muon-setup service; Not now goes back to Printers,
 * and the card stays.
 *
 * Contract with MuonOS (KAN-9476): the printer's hotspot redirects to
 * `/printers/new/<identity suffix, lowercased>?from=hotspot`, where the suffix is
 * the 4-hex `suffix` from /server/muon/identity (the frames' "serial last 4").
 * `id` is matched
 * case-insensitively (367A and 367a are the same printer) and `from=hotspot`
 * is kept exactly as it is.
 *
 * `from=hotspot` says the page was opened through the printer's own hotspot
 * (KAN-9302): the first row then reads "Join the printer's hotspot".
 */
@Component({
  components: { FrameIcon, SetupWifiSteps },
  metaInfo () {
    return { title: this.$t('app.muon.new_printer.title').toString() }
  }
})
export default class NewPrinter extends Vue {
  @Prop({ type: String, default: '' })
  readonly id!: string

  @Prop({ type: [String, Array], default: '' })
  readonly from!: string | string[]

  started = false

  /** Arrived from the hotspot: set-up is starting by itself ("Starting set-up…"). */
  autoStarting = false

  get viaHotspot (): boolean {
    return (Array.isArray(this.from) ? this.from[0] : this.from) === 'hotspot'
  }

  /** "…4F2K": the last four of the serial, as the card shows it. */
  get serial (): string {
    return this.id.trim().toUpperCase()
  }

  /**
   * The printer's own identity suffix, from Moonraker /server/muon/identity
   * (the same 4 hex as in "Boxwood · 367A"). Empty while unknown: not
   * asked yet, no answer, an error, a timeout or no such field.
   */
  identitySuffix = ''

  get knownSuffix (): string {
    return this.identitySuffix
  }

  /** The link is for another printer than the one that answered. */
  get mismatch (): boolean {
    return this.knownSuffix !== '' && this.knownSuffix.toLowerCase() !== this.id.trim().toLowerCase()
  }

  get hotspotSsid (): string {
    return setupState.state?.hotspot?.ssid ?? this.$t('app.muon.new_printer.hotspot_name_unknown').toString()
  }

  get connectionTitle (): string {
    if (this.viaHotspot) return this.$t('app.muon.new_printer.connected.hotspot').toString()
    return this.hasBluetooth
      ? this.$t('app.muon.new_printer.connected.bluetooth').toString()
      : this.$t('app.muon.new_printer.connected.network').toString()
  }

  get connectionNote (): string {
    if (this.viaHotspot) return ''
    return this.hasBluetooth ? this.$t('app.muon.new_printer.connected.found').toString() : ''
  }

  /** iPhone has no Web Bluetooth: there the printer is on this network or its hotspot. */
  get hasBluetooth (): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator
  }

  get steps (): NewPrinterStep[] {
    return [
      this.viaHotspot
        ? {
            id: 'wifi',
            icon: 'wifi',
            title: this.$t('app.muon.new_printer.steps.hotspot').toString(),
            note: this.hotspotSsid
          }
        : {
            id: 'wifi',
            icon: 'wifi',
            title: this.$t('app.muon.new_printer.steps.wifi').toString(),
            note: this.$t('app.muon.new_printer.steps.wifi_note').toString(),
            wide: true
          },
      {
        id: 'name',
        icon: 'edit',
        title: this.$t('app.muon.new_printer.steps.name').toString(),
        note: this.$t('app.muon.new_printer.steps.name_note').toString(),
        wide: true
      },
      {
        id: 'account',
        icon: 'user',
        title: this.$t('app.muon.new_printer.steps.account').toString(),
        note: this.$t('app.muon.new_printer.steps.account_note').toString(),
        more: this.$t('app.muon.new_printer.steps.account_more').toString()
      }
    ]
  }

  get client (): SetupClient {
    return setupClient()
  }

  async created () {
    if (this.viaHotspot && !this.autoStartDone()) this.autoStarting = true
    await this.lookUpIdentity()
    // From the hotspot, set-up starts by itself (KAN-9302), once the printer's
    // own state has answered.
    if (this.viaHotspot) {
      let answered: unknown = null
      try { answered = await this.client.get() } catch { /* unknown: do not start */ }
      this.autoStart(!!answered)
    }
  }

  private async lookUpIdentity () {
    // One look at the printer's identity, to check the link is for it. Any
    // error, timeout or missing field leaves the suffix unknown, which allows
    // set-up (hosted, or not on the printer's network).
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), IDENTITY_TIMEOUT_MS)
    try {
      const response = await window.fetch('/server/muon/identity', {
        credentials: 'omit', cache: 'no-store', signal: controller.signal
      })
      if (!response.ok) return
      const body = await response.json()
      const suffix = (body?.result ?? body)?.suffix
      if (typeof suffix === 'string' && /^[0-9a-fA-F]{4}$/.test(suffix.trim())) this.identitySuffix = suffix.trim()
    } catch { /* unknown: allow */ } finally {
      clearTimeout(timer)
    }
  }

  private get autoStartKey (): string {
    return `muon.new-printer.auto-started.${this.id.trim().toLowerCase()}`
  }

  private autoStartDone (): boolean {
    try { return window.sessionStorage.getItem(this.autoStartKey) !== null } catch { return false }
  }

  /**
   * KAN-9302: the hotspot's captive page sends the phone here, and set-up
   * starts as if Start set-up were pressed. Once only: never for a link for
   * another printer, a printer that is set up, or set-up another person is
   * already running; a reload while this tab drives set-up resumes it
   * without a second start, and a tab that backed out with Not now is not
   * started again.
   */
  private autoStart (answered: boolean) {
    this.autoStarting = false
    const state = setupState.state
    if (!answered || !state || this.mismatch) return
    if (state.state !== 'complete' && state.driver?.client_id === setupState.local.clientId) {
      this.started = true
      this.client.start()
      return
    }
    if (state.state !== 'new' || state.driver || this.autoStartDone()) return
    try { window.sessionStorage.setItem(this.autoStartKey, '1') } catch { /* no storage: still once per page load */ }
    this.start()
  }

  /** Not now, while set-up is starting: no start, and Printers. */
  notNow () {
    this.autoStarting = false
    try { window.sessionStorage.setItem(this.autoStartKey, '1') } catch { /* nothing to keep */ }
    this.$router.push('/').catch(() => { /* already there */ })
  }

  start () {
    if (this.mismatch) return
    this.started = true
    this.client.start()
  }

  destroyed () {
    if (this.started) this.client.stop()
  }
}
</script>

<style lang="scss" scoped>
.new-printer {
  min-height: 100vh;
  color: var(--m3d-text);
}

.new-printer__top {
  display: flex;
  align-items: center;
  padding: 16px 24px;
}

.new-printer__body {
  display: grid;
  grid-template-columns: minmax(0, 320px) minmax(0, 480px);
  gap: 40px;
  justify-content: center;
  align-items: start;
  padding: 24px 16px;
}

.new-printer__art {
  display: flex;
  align-items: flex-end;
  min-height: 220px;
  padding: 16px;
  border-radius: 12px;
  background: var(--m3d-surface, rgba(127, 127, 127, 0.1));
  color: var(--m3d-text-muted);
}

.new-printer__frame {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  grid-column: 2;
}

.new-printer__back {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 12.5px;
}

.new-printer__eyebrow {
  font-size: var(--m3d-text-sm);
  letter-spacing: 0.08em;
  color: var(--m3d-text-muted);
}

.new-printer__title {
  margin: 0;
  font-size: 24px;
  line-height: 32px;
}

.new-printer__sub,
.new-printer__foot {
  margin: 0;
  color: var(--m3d-text-muted);
}

.new-printer__foot {
  font-size: 12.5px;
  line-height: 18px;
}

.new-printer__card {
  align-self: stretch;
  margin: 8px 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--m3d-line, rgba(127, 127, 127, 0.3));
  border-radius: 12px;
}

.new-printer__row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding: 8px 16px;

  & + & {
    border-top: 1px solid var(--m3d-line, rgba(127, 127, 127, 0.3));
  }
}

.new-printer__n {
  width: 16px;
  color: var(--m3d-text-muted);
  text-align: center;
}

.new-printer__dot {
  display: inline-flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;

  &.is-ok {
    color: var(--m3d-ok, #1a7f4b);
  }
}

.new-printer__note {
  display: block;
  color: var(--m3d-text-muted);
  font-size: var(--m3d-text-sm);
}

.new-printer__mismatch {
  margin: 8px 0;
  padding: 12px 16px;
  border-radius: 12px;
  border: 1px solid var(--m3d-line, rgba(127, 127, 127, 0.3));
}

.new-printer__actions {
  display: flex;
  gap: 12px;

  .lib-btn {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
}

.new-printer__starting {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  align-self: stretch;
  margin: 8px 0;

  .lib-btn {
    min-height: 44px;
  }
}

.new-printer__starting-text {
  margin: 0;
  font-size: 18px;
}

.new-printer__walk {
  align-self: stretch;
}

@media (max-width: 899px) {
  .new-printer__body {
    grid-template-columns: minmax(0, 1fr);
  }

  .new-printer__art {
    display: none;
  }

  .new-printer__frame {
    grid-column: 1;
  }
}

@media (max-width: 699px) {
  .new-printer__wide {
    display: none;
  }

  .new-printer__top {
    padding: 12px;
  }

  .new-printer__actions {
    align-self: stretch;
    flex-direction: column;
  }
}
</style>
