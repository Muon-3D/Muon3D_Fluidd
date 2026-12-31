<template>
  <section
    class="wf"
    :class="{ 'wf--compact': compact, 'wf--page': !compact }"
    data-tid="wifi-card"
  >
    <header
      v-if="compact"
      class="wf__head"
    >
      <div class="wf__titles">
        <h2>Wi-Fi</h2>
        <p v-if="!locked && powered !== false">
          {{ connectedNetwork ? `On ${connectedNetwork.ssid} · signal ${connectedNetwork.signal}%` : currentName ? `On ${currentName}` : onWifi ? 'On Wi-Fi' : currentText }}
        </p>
      </div>
      <p v-if="!locked && powered === false">
        Wi-Fi is off. Turn it on in Settings.
      </p>
      <button
        v-if="!locked && powered !== false"
        type="button"
        class="wf__refresh"
        :disabled="fetching"
        aria-label="Look for networks again"
        data-tid="wifi-refresh"
        @click="fetchDevices(true)"
      >
        <frame-icon
          name="refresh"
          small
        />
      </button>
    </header>

    <protected-notice class="wf__span" />
    <permission-refusal-notice
      class="wf__span"
      :refusal="refusal"
      @dismiss="refusal = null"
    />
    <!-- Said before a network is picked and a password typed, not after. -->
    <p
      v-if="joinElsewhere"
      class="wf__note wf__span"
      role="status"
      data-tid="wifi-join-elsewhere"
    >
      {{ joinElsewhere }}
      <router-link
        v-if="notSetUp && setupLink"
        class="cbtn cbtn--sm"
        :to="setupLink"
        data-tid="wifi-go-to-setup"
      >
        {{ $t('app.muon.setup.not_set_up.go') }}
      </router-link>
    </p>
    <p
      v-if="routeProblem"
      class="wf__note wf__span"
      role="status"
      :data-problem="routeProblem.kind"
      data-tid="wifi-route-problem"
    >
      {{ routeProblem.message }}
      <wifi-local-connection v-if="remote && routeProblem.kind === 'not-available' && !locked" />
    </p>
    <div
      v-if="joinCheck"
      class="wf__note wf__note--warn wf__span"
      role="status"
      :data-phase="joinCheck.phase"
      data-tid="wifi-join-check"
    >
      <p data-tid="wifi-join-check-text">
        {{ joinCheckText }}
      </p>
      <ol
        v-if="joinCheck.phase === 'lost'"
        data-tid="wifi-join-steps"
      >
        <li>{{ $t('app.wifi.join.step_join', { ssid: joinCheck.ssid }) }}</li>
        <li v-if="joinCheck.previous">
          {{ $t('app.wifi.join.step_previous', { previous: joinCheck.previous }) }}
        </li>
        <li>{{ $t('app.wifi.join.step_other') }}</li>
      </ol>
    </div>

    <section
      v-if="!compact && !locked"
      class="stile wf__box"
      data-tid="wifi-box"
    >
      <header class="stile__head">
        <frame-icon name="wifi" />
        <h2>Wi-Fi</h2>
        <span class="stile__aside">
          <tone-pill
            :tone="powered !== false && onWifi ? 'ok' : 'off'"
            data-tid="wifi-pill"
          >{{ pillText }}</tone-pill>
          <button
            v-if="powered !== false"
            type="button"
            class="cbtn cbtn--sm"
            :disabled="fetching || toggling || joining"
            data-tid="wifi-refresh"
            @click="fetchDevices(true)"
          >
            <frame-icon
              name="refresh"
              small
            />
            Scan
          </button>
          <toggle-switch
            v-if="powered !== null"
            label="Wi-Fi"
            :value="powered"
            :disabled="toggling || joining || joinCheck?.phase === 'checking'"
            :aria-busy="toggling"
            data-tid="wifi-toggle"
            @input="toggleDevice"
          />
        </span>
      </header>
      <p
        v-if="wifiError"
        class="stile__note"
        role="alert"
      >
        {{ wifiError }}
      </p>
      <div
        v-if="powered !== false && !toggling"
        class="wf__connected"
        :class="{ 'wf__connected--on': onWifi }"
        data-tid="wifi-connected"
      >
        <template v-if="onWifi">
          <div class="wf__now">
            <span class="srow__ico wf__now-ico"><frame-icon name="wifi" /></span>
            <div class="wf__now-text">
              <div
                class="wf__now-name"
                data-tid="wifi-connected-name"
              >
                {{ currentName || 'Connected to Wi-Fi' }}
              </div>
              <div
                v-if="!currentName && current !== null"
                class="stile__note"
                data-tid="wifi-unnamed"
              >
                {{ printerWord }} doesn't share this network's name.
              </div>
              <div
                v-if="connectedNetwork"
                class="stile__note"
              >
                {{ [band(connectedNetwork), connectedNetwork.security || 'Open', `${signalText(connectedNetwork.signal)} signal`].filter(Boolean).join(' · ') }}
              </div>
            </div>
          </div>
          <dl class="wf__kv">
            <div v-if="wifiIp">
              <dt>IP address</dt>
              <dd class="wf__mono">
                {{ wifiIp }}
              </dd>
            </div>
            <div v-if="connectedNetwork">
              <dt>Signal</dt>
              <dd>{{ connectedNetwork.signal }}%</dd>
            </div>
            <div v-if="hostname">
              <dt>Address</dt>
              <dd>{{ hostname }}.local</dd>
            </div>
          </dl>
          <div
            v-if="currentName"
            class="wf__now-acts"
          >
            <span
              v-if="!remote && disconnectIsPanelOnly"
              class="wf__note"
              data-tid="wifi-disconnect-panel"
            >{{ panelOnlyNote }}</span>
            <button
              v-else
              type="button"
              class="cbtn cbtn--sm"
              data-tid="wifi-disconnect"
              @click="disconnectConfirmDialog = true"
            >
              {{ $t('app.general.btn.disconnect') }}
            </button>
            <button
              v-if="connectedNetwork && !isHidden(connectedNetwork)"
              type="button"
              class="cbtn cbtn--sm cbtn--danger"
              data-tid="wifi-forget"
              @click="forgetConfirm(connectedNetwork)"
            >
              Forget this network
            </button>
          </div>
        </template>
        <p
          v-else
          class="stile__note"
          role="status"
          data-tid="wifi-current-state"
        >
          {{ currentText }}{{ place === 'none' ? '. Pick one from the list to join it.' : '' }}
        </p>
      </div>

      <div
        v-if="powered !== false && !toggling"
        class="wf__available"
        data-tid="wifi-available"
      >
        <h3 class="stile__group-title wf__group-title">
          <span>Other networks</span>
          <span
            v-if="otherNetworks.length"
            class="wf__found"
            data-tid="wifi-found"
          >{{ otherNetworks.length }} found</span>
        </h3>
        <div
          class="slist"
          data-tid="wifi-networks"
        >
          <p
            v-if="!wifi_available_networks.length"
            class="stile__note wf__empty"
            :role="scanState === 'failed' ? 'alert' : undefined"
            data-tid="wifi-list-state"
          >
            {{ listStateText }}
            <button
              v-if="scanState !== 'loading'"
              type="button"
              class="cbtn cbtn--sm"
              :disabled="toggling || joining"
              data-tid="wifi-retry"
              @click="retryList"
            >
              Try again
            </button>
          </p>
          <div
            v-for="network in otherNetworks"
            :key="network.ssid"
            class="srow wf__net"
            :data-ssid="network.ssid"
          >
            <span class="srow__ico"><frame-icon :name="network.security ? 'lock' : 'wifi'" /></span>
            <div
              class="srow__text"
              :title="networkFacts(network)"
            >
              <span class="srow__t">{{ network.ssid }}</span>
              <span class="srow__s">{{ rowState(network) }}{{ band(network) ? ` · ${band(network)}` : '' }}</span>
              <span
                class="srow__s wf__detail"
                data-tid="wifi-detail"
              >{{ detail(network) }}</span>
            </div>
            <svg
              class="wf__bars"
              viewBox="0 0 20 16"
              role="img"
              :aria-label="`${signalText(network.signal)} signal`"
            >
              <rect
                v-for="bar in 4"
                :key="bar"
                :x="(bar - 1) * 5"
                :y="16 - bar * 4"
                width="3.5"
                :height="bar * 4"
                rx="1"
                :class="{ 'wf__bar--on': bar <= signalLevel(network.signal) }"
              />
            </svg>
            <span class="srow__act">
              <button
                v-if="knownSsids.has(network.ssid)"
                type="button"
                class="cbtn cbtn--sm cbtn--ghost"
                data-tid="wifi-forget"
                @click="forgetConfirm(network)"
              >
                Forget
              </button>
              <button
                type="button"
                class="cbtn cbtn--sm"
                data-tid="wifi-join"
                @click="onNetworkClick(network)"
              >
                Connect
              </button>
            </span>
          </div>
        </div>
        <div class="wf__search">
          <button
            type="button"
            class="cbtn cbtn--sm cbtn--ghost"
            :disabled="toggling || joining"
            data-tid="wifi-manual"
            @click="openManualDialog"
          >
            Enter a network name
          </button>
          <button
            type="button"
            class="cbtn cbtn--sm"
            :disabled="fetching || toggling || joining"
            data-tid="wifi-search-again"
            @click="fetchDevices(true)"
          >
            <frame-icon
              name="refresh"
              small
            />
            {{ fetching ? 'Searching…' : 'Search again' }}
          </button>
        </div>
      </div>
    </section>

    <div
      v-if="compact && !locked && powered !== false"
      class="wf__list"
      data-tid="wifi-networks"
    >
      <p
        v-if="!wifi_available_networks.length"
        class="wf__note wf__note--pad"
        data-tid="wifi-list-state"
      >
        {{ listStateText }}
        <button
          v-if="scanState !== 'loading'"
          type="button"
          class="cbtn cbtn--sm"
          :disabled="toggling || joining"
          data-tid="wifi-retry"
          @click="retryList"
        >
          Try again
        </button>
      </p>
      <div
        v-for="network in shownNetworks"
        :key="network.ssid"
        class="wf__row"
        :class="{ 'wf__row--on': network.in_use }"
        :data-ssid="network.ssid"
      >
        <button
          type="button"
          class="wf__main"
          :title="networkFacts(network)"
          @click="onNetworkClick(network)"
        >
          <svg
            class="wf__bars"
            viewBox="0 0 20 16"
            aria-hidden="true"
          >
            <rect
              v-for="bar in 4"
              :key="bar"
              :x="(bar - 1) * 5"
              :y="16 - bar * 4"
              width="3.5"
              :height="bar * 4"
              rx="1"
              :class="{ 'wf__bar--on': bar <= signalLevel(network.signal) }"
            />
          </svg>
          <span class="wf__name">
            <b>{{ network.ssid }}</b>
            <span>{{ rowState(network) }}</span>
          </span>
        </button>
      </div>
    </div>

    <v-dialog
      v-model="disconnectConfirmDialog"
      max-width="420"
    >
      <div class="wf__dialog">
        <h3>{{ $t('app.wifi.modal.disconnect.title') }}</h3>
        <p v-if="!onHotspot">
          {{ disconnectMessage }}
        </p>
        <div class="wf__buttons">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            @click="disconnectConfirmDialog = false"
          >
            {{ $t('app.general.btn.cancel') }}
          </button>
          <button
            type="button"
            class="cbtn cbtn--danger"
            @click="disconnect"
          >
            {{ $t('app.general.btn.disconnect') }}
          </button>
        </div>
      </div>
    </v-dialog>

    <v-dialog
      v-model="showWarningDialog"
      max-width="420"
    >
      <div class="wf__dialog">
        <h3>{{ $t('app.wifi.modal.warning.title') }}</h3>
        <p data-tid="wifi-warning-text">
          {{ warningMessage }}
        </p>
        <div class="wf__buttons">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            :disabled="acceptWarning_loading"
            @click="showWarningDialog = false"
          >
            {{ $t('app.general.btn.cancel') }}
          </button>
          <button
            type="button"
            class="cbtn cbtn--primary"
            :disabled="acceptWarning_loading"
            data-tid="wifi-proceed"
            @click="acceptWarning"
          >
            {{ $t('app.general.btn.Proceed') }}
          </button>
        </div>
      </div>
    </v-dialog>

    <v-dialog
      v-model="showPasswordDialog"
      max-width="420"
    >
      <div class="wf__dialog">
        <h3>{{ $t('app.wifi.key_for', { ssid: selectedNetwork?.ssid }) }}</h3>
        <v-text-field
          v-model="password"
          :error-messages="passwordError ? [passwordError] : []"
          v-bind="keyField(showKey)"
          outlined
          dense
          hide-details="auto"
          data-tid="wifi-key"
          @input="passwordError = null"
          @keydown.enter.prevent="!$event.isComposing && connectWithPassword()"
        >
          <template #append>
            <wifi-eye v-model="showKey" />
          </template>
        </v-text-field>
        <small>{{ $t('app.wifi.key_hint') }}</small>
        <p data-tid="wifi-password-hint">
          {{ selectedNetwork && selectedNetwork.typed ? 'Leave it empty if the network has no password, or the printer has already saved it.' : $t('app.wifi.join.empty_hint') }}
        </p>
        <div class="wf__buttons wf__buttons--join">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            data-tid="wifi-password-cancel"
            @click="showPasswordDialog = false"
          >
            {{ $t('app.general.btn.cancel') }}
          </button>
          <button
            type="button"
            class="cbtn cbtn--primary"
            data-tid="wifi-connect"
            @click="connectWithPassword"
          >
            {{ $t('app.general.btn.connect') }}
          </button>
        </div>
      </div>
    </v-dialog>

    <v-dialog
      v-model="showManualDialog"
      max-width="420"
    >
      <div class="wf__dialog">
        <h3>Enter a network name</h3>
        <v-text-field
          v-model="manualName"
          label="Network name"
          :error-messages="manualError ? [manualError] : []"
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          outlined
          dense
          hide-details="auto"
          data-tid="wifi-manual-name"
          @input="manualError = null"
          @keyup.enter="useTypedName"
        />
        <div class="wf__buttons">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            @click="showManualDialog = false"
          >
            {{ $t('app.general.btn.cancel') }}
          </button>
          <button
            type="button"
            class="cbtn cbtn--primary"
            data-tid="wifi-manual-next"
            @click="useTypedName"
          >
            Continue
          </button>
        </div>
      </div>
    </v-dialog>

    <wifi-plain-send
      v-if="plainAsk"
      :printer="printerLabel"
      :blocked="plainAsk.blocked"
      :unconfirmed="plainAsk.unconfirmed"
      :return-to="opener"
      @send="sendPlainly"
      @cancel="plainAsk = null"
    />
  </section>
</template>

<script lang="ts">
import './settingsWords'
import { clearOnLeave, keyField } from '@/components/widgets/wifi/keyField'
import WifiEye from '@/components/widgets/wifi/WifiEye.vue'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import '@/icons/more'
import { useAuxApi } from '@/aux_api/useAuxApi'
import { PANEL_ONLY_NOTE, classifyRefusal, isPanelOnlyRefusal, notYetMessage, refusedHere, routeFor, panelOnlyMessage } from '@/services/wifi/panel-only'
import { notYet, notePrinterNotYet, setupPage, waitsForSetup } from '@/services/muon-setup/waiting'
import { refreshGatePermissions, valueFor } from '@/services/gates'
import { selectedSettingsKey } from '@/services/settings/printer'
import type { RefusalKind } from '@/services/wifi/panel-only'
import PermissionRefusalNotice from './PermissionRefusalNotice.vue'
import type { DeviceWifi } from '@/aux_api/models/device-wifi'
import { useHotspotCheck } from '@/aux_api/useHotspotCheck'
import { useWifiProbeFor, wifiProbe } from '@/services/wifi/saved-probe'
import { cloudState } from '@/services/muon-cloud/state'
import { SCAN_BUSY_DELAYS_MS, isBusy } from '@/services/wifi/scan-retry'
import { NmcliDropped, NmcliOwner, isDropped, nmcli, nmcliPrinterKey } from '@/services/wifi/nmcli-queue'
import { JOIN_POST_TIMEOUT_MS, JOIN_PROBE_TIMEOUT_MS, confirmJoin, linkDropped, restoredFrom, withDeadline } from '@/services/wifi/join-outcome'
import { validPsk } from '@/services/muon-setup/wifiCopy'
import { managedNetworkProblem } from '@/services/wifi/network-route'
import { remoteWarningKind } from '@/services/wifi/route-warning'
import { forgetWifiCurrent, setWifiCurrent } from '@/services/wifi/current'
import { shownPrinterName } from '@/util/printer-name'
import type { ManagedNetworkProblem } from '@/services/wifi/network-route'
import { EventBus } from '@/eventBus'
import { browserForbidsPlain, postPlain, unconfirmedText, unencrypted } from '@/services/wifi/plain-send'
import { DIFFERENT_PRINTER_LINE, verifyLocalIdentity } from '@/services/muon-cloud/identity-check'
import { moonrakerErrorMessage } from '@/store/protection/helpers'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import TonePill from '@/components/printers/TonePill.vue'
import { interfaceIp, signalWord } from '@/services/system/model'

// The quick menu and the settings card can open on the same route together.
// Share only concurrent reads, never a cached result or a write.
function sharedRead<T> () {
  const pending = new Map<string, { owner: NmcliOwner, result: Promise<T> }>()
  return (printer: string, owner: NmcliOwner, read: () => Promise<T>) => {
    const current = pending.get(printer)
    if (current && !current.owner.dropped) return current.result
    const result = read().finally(() => {
      if (pending.get(printer)?.result === result) pending.delete(printer)
    })
    pending.set(printer, { owner, result })
    return result
  }
}

const readPower = sharedRead<boolean | null>()
const readScan = sharedRead<{ data: DeviceWifi[] }>()

const { onHotspot } = useHotspotCheck()

/** What the network the printer is on is called when it does not broadcast its name. */
const HIDDEN_NAME = 'Hidden network'

/**
 * A scan that has not answered by now failed (KAN-12699). Neither Axios nor the Bluetooth transport gives up by itself,
 * so one lost answer left the page on "Looking for networks" for good, with Search again greyed out.
 */
export const SCAN_DEADLINE_MS = 45_000
/** On the printer's own network a join may wait this long behind a slow scan, so the scan is given longer. */
const LAN_SCAN_DEADLINE_MS = 75_000
/** The printer keeps a scan for 10 s (MuonOS SCAN_TTL) and answers from it: only after that does it listen again. */
const SECOND_LOOK_MS = 11_000
/** The saved-networks read is a label on rows already shown: it is given up on sooner. */
export const SAVED_DEADLINE_MS = 15_000

/** A join this card decided not to send; the message is for the person. */
class NotSent extends Error {}

type AggWifi = DeviceWifi & { chanList?: string; freqList?: string }
/** A scanned network, or a name typed by hand. */
type PickedNetwork = DeviceWifi & { typed?: boolean }
type JoinBody = { ssid: string, password?: string, hidden?: boolean }

/** MuonOS's not-saved 404 names the profile; a route the image lacks is FastAPI's bare "Not Found". */
function routeMissing (error: unknown): boolean {
  const response = (error as { response?: { status?: number, data?: { detail?: unknown } } })?.response
  return response?.status === 404 && response.data?.detail === 'Not Found'
}

@Component({
  components: {
    WifiEye,
    ToggleSwitch,
    TonePill,
    PermissionRefusalNotice,
    WifiLocalConnection: () => import('./WifiLocalConnection.vue'),
    WifiPlainSend: () => import('./WifiPlainSend.vue')
  }
})
export default class WifiManagerCard extends Vue {
  @Prop({ type: Boolean }) readonly menuCollapsed?: boolean

  /** The rail's quick menu: the network it's on and the next few, to join with the same warnings. */
  @Prop({ type: Boolean }) readonly compact?: boolean

  /** The printer's permission store refused the last action (KAN-2457): who may do it, not a panel-only printer. */
  refusal: Extract<RefusalKind, { kind: 'permission' }> | null = null

  /** Keeps a permission refusal for the notice; false for any other error. */
  private takePermissionRefusal (err: unknown): boolean {
    const r = classifyRefusal(err)
    if (r.kind !== 'permission') return false
    this.refusal = r
    return true
  }

  /** The printer is new: a network is joined in its set-up. */
  get notSetUp (): boolean {
    return waitsForSetup(this.$store.state?.config?.apiUrl ?? '')
  }

  get setupLink () {
    return setupPage()
  }

  /** Why no network can be joined from this page, and where it is done instead; null when it can. */
  get joinElsewhere (): string | null {
    const name = this.printerLabel
    if (this.notSetUp) return notYetMessage(notYet.reason ?? 'setup_not_finished', name)
    if (refusedHere.join || this.joinRule === 'owner_at_printer') return this.$t('app.wifi.join.at_screen', { name }).toString()
    return null
  }

  /** The printer's own setting for who may change its Wi-Fi; undefined until it has said. */
  private get joinRule (): string | undefined {
    return valueFor('perms', selectedSettingsKey(this.$store))?.wifi_change
  }

  // Dialog & connection state
  disconnectConfirmDialog = false
  showWarningDialog = false
  keyField = keyField
  showKey = false
  showPasswordDialog = false
  selectedNetwork: PickedNetwork | null = null
  password = ''
  showManualDialog = false
  manualName = ''
  manualError: string | null = null
  /** A join waiting for "send without encryption?" (KAN-12698). Dropped with the answer: the yes is never kept. */
  plainAsk: { body: JoinBody, url: string, printer: string, blocked: boolean, unconfirmed: boolean } | null = null
  /** What opened the join, to give the focus back to. */
  opener: HTMLElement | null = null
  /** What the last scan came to (KAN-12699): 'loading' until one is answered or fails. */
  scanState: 'loading' | 'answered' | 'failed' = 'loading'
  /** Why the typed password can't be sent; null when it can. */
  passwordError: string | null = null
  /** The join POST is in flight: no rescan meanwhile. */
  joining = false
  /** A join whose answer never came: being checked, or contact lost. */
  joinCheck: { ssid: string, previous: string | null, phase: 'checking' | 'lost' } | null = null
  private pageGeneration = 0
  private destroyed = false

  /** Every dismissal (Cancel, Esc, a click outside) leaves nothing typed behind for the next join. */
  @Watch('showPasswordDialog')
  onPasswordDialogChanged (open: boolean) {
    if (open) return
    this.showKey = false
    this.password = ''
    this.passwordError = null
  }

  // Menu state
  menuOpen: Record<string, boolean> = {}

  // Wi-Fi scan data
  wifi_available_networks: DeviceWifi[] = []
  knownSsids = new Set<string>()
  /** SSIDs the per-SSID fallback has asked about: the page session's, see saved-probe.ts. */
  get testedSsids (): Set<string> { return wifiProbe.asked }
  wifiOrder: string[] = []
  private intervalId: ReturnType<typeof setInterval> | null = null

  /**
   * The network the printer is on, as the printer itself last said (KAN-12957): its name, 'unnamed' when it is on one
   * and leaves its name out, 'none' when it said it is on none, or null while nobody has read it. A scan that does not list it is not a "no": with one radio for Wi-Fi, the
   * hotspot and Bluetooth, a scan can miss networks, the printer's own among them.
   */
  current: { ssid: string } | 'unnamed' | 'none' | null = null
  /** The Wi-Fi address the printer had when this page took it off its network: until it changes it says nothing. */
  private leftAddress = ''
  /** The one more look a short list gets over a remote route, where nothing polls. */
  private secondLook: ReturnType<typeof setTimeout> | null = null
  private lookedTwice = false

  refresh () {
    this.wifi_available_networks = []
    this.wifiOrder = []
    this.scanState = 'loading'
    this.current = null
    this.lookedTwice = false
    this.dropSecondLook()
  }

  /** This page has just taken the printer off its network: what was known of it is old, its address too. */
  private noteLeft () {
    this.leftAddress = this.wifiIp
    this.current = null
  }

  private dropSecondLook () {
    if (this.secondLook) clearTimeout(this.secondLook)
    this.secondLook = null
  }

  /** The name of the network the printer is on, from the scan or its own word; '' when it is on none or it isn't known. */
  get currentName (): string {
    return this.connectedNetwork?.ssid ?? (this.current && typeof this.current === 'object' ? this.current.ssid : '')
  }

  /**
   * What is known of where the printer is. MuonOS can leave a network out of its lists, so "on none of the ones listed"
   * is not "on none": a Wi-Fi address, or a device that says it is connected, outweighs the lists.
   */
  get place (): 'named' | 'unnamed' | 'none' | null {
    if (this.currentName) return 'named'
    if (this.current === 'unnamed' || (this.wifiIp && this.wifiIp !== this.leftAddress)) return 'unnamed'
    return this.current === 'none' ? 'none' : null
  }

  get onWifi (): boolean {
    return this.place === 'named' || this.place === 'unnamed'
  }

  /** The printer by its short name, to begin a sentence with. */
  get printerWord (): string {
    const name = shownPrinterName(this.printerLabel)
    return name === 'the printer' ? 'The printer' : name
  }

  /** What stands in for a network's name: only a printer that said "none" is said to be on none. */
  get currentText (): string {
    if (this.place === 'none') return 'Not on a Wi-Fi network'
    const printer = shownPrinterName(this.printerLabel)
    return this.reading ? `Checking which network ${printer} is on…` : `Couldn't read which network ${printer} is on`
  }

  get pillText (): string {
    if (this.powered === false) return 'Off'
    if (this.onWifi) return 'Online'
    return this.place === 'none' ? 'Not connected' : this.reading ? 'Checking' : 'Not known'
  }

  /** The first answers are still on their way. */
  get reading (): boolean {
    return this.scanState === 'loading' || this.fetching
  }

  /** What the empty list says. */
  get listStateText (): string {
    if (this.scanState === 'failed') return "Couldn't load the list of networks. You can still type a network's name."
    if (this.scanState === 'answered') return 'No networks found.'
    return 'Looking for networks…'
  }

  get onHotspot () {
    return onHotspot.value
  }

  // MuonOS network protection is on and this browser has no identity, so
  // every Wi-Fi request would be refused. The notice says so instead, and
  // polling waits until that changes.
  get locked (): boolean {
    return this.$store.getters['protection/isLocked']
  }

  // Reached over Bluetooth or Muon3D (Iroh): the Aux client sends each Wi-Fi
  // call to muon-link's own route instead (KAN-3601), so nothing here changes
  // by route. What can differ is the answer: an older muon-link has no such
  // route, or the owner turned the route off, and the note says which.
  get remote (): boolean {
    return printerTransportBinding.remote
  }

  /** The text before a join: what this route loses when the printer changes network. */
  get warningMessage (): string {
    const kind = remoteWarningKind(this.remote)
    if (kind) return this.$t(`app.wifi.modal.warning.${kind}_message`).toString()
    return (this.onHotspot ? this.$t('app.wifi.modal.warning.hotspot_message') : this.$t('app.wifi.modal.warning.message')).toString()
  }

  /** The text before a disconnect, likewise. */
  get disconnectMessage (): string {
    const kind = remoteWarningKind(this.remote)
    return this.$t(kind ? `app.wifi.modal.disconnect.${kind}_message` : 'app.wifi.modal.disconnect.message').toString()
  }

  /** Why this connection can't change Wi-Fi, from the last answer; null when it can (or has not been asked). */
  routeProblem: ManagedNetworkProblem | null = null

  @Watch('locked')
  onLockChanged () {
    this.stopPolling()
    this.openDevice()
  }

  @Watch('remote')
  onRemoteChanged () {
    this.routeProblem = null
    // The per-SSID fallback is an Aux API route: what a remote route said about /wifi/saved says nothing about this one.
    wifiProbe.savedUnsupported = false
    wifiProbe.showUnsupported = false
    this.stopPolling()
  }

  auxApi = useAuxApi()

  /** This card's calls to this printer's nmcli queue; dropped when the card goes or the printer changes. */
  private nmcliOwner = new NmcliOwner()

  get nmcliPrinter (): string {
    return nmcliPrinterKey(this.remote, this.auxApi.basePath?.(), cloudState.activePrinterId)
  }

  private nmcliOwnerPrinter = ''

  /** This card's owner for the printer it talks to now: a new printer or route drops the last one's queued calls. */
  private ownerForPrinter (): NmcliOwner {
    const printer = this.nmcliPrinter
    if (printer !== this.nmcliOwnerPrinter) {
      this.nmcliOwner.drop()
      this.nmcliOwner = new NmcliOwner()
      this.nmcliOwnerPrinter = printer
    }
    return this.nmcliOwner
  }

  @Watch('nmcliPrinter')
  onNmcliPrinterChanged () {
    if (this.destroyed) return
    this.ownerForPrinter()
    // A join sent to the last printer is nobody's now: this card is for the new one, which is scanned and polled again.
    this.joining = false
    this.joinCheck = null
    this.plainAsk = null
    this.showPasswordDialog = false
    this.showManualDialog = false
    this.stopPolling()
    this.openDevice()
  }

  /** An nmcli-backed Aux call, in this printer's queue. */
  private aux<T> (call: () => Promise<T>, options: { delays?: number[] } = {}): Promise<T> {
    if (this.destroyed) return Promise.reject(new NmcliDropped())
    const owner = this.ownerForPrinter()
    return nmcli(call, { ...options, printer: this.nmcliOwnerPrinter, owner })
  }

  /** True while this card is still on the printer it was asked about. */
  private onPrinterNow (): () => boolean {
    const printer = this.nmcliPrinter
    return () => !this.destroyed && this.nmcliPrinter === printer
  }

  powered: boolean | null = null
  toggling = false
  wifiError = ''
  private revision = 0

  private async readDevicePower () {
    const { data } = await this.aux(() => this.auxApi.wifi.wifiStatusWifiDeviceStatusGet({ timeout: 10000 }))
    if (typeof data?.state !== 'string') return null
    if (data.state === 'connected') this.current = data.connection ? { ssid: data.connection } : 'unnamed'
    else if (data.state === 'disconnected') this.current = 'none'
    return data.state === 'connected' || !data.user_disconnected
  }

  // Read once on entry. A printer without device status still supports scans.
  async openDevice () {
    const revision = ++this.revision
    const onPrinter = this.onPrinterNow()
    this.powered = null
    this.toggling = false
    this.wifiError = ''
    this.refusal = null
    this.knownSsids = new Set()
    this.fetching = false
    this.refresh()
    if (this.locked) {
      this.nmcliOwner.drop()
      this.nmcliOwner = new NmcliOwner()
      return
    }
    // Over Bluetooth or Muon3D the scan can take most of a minute: say meanwhile what the printer knows without one.
    if (this.remote) this.readCurrentFirst()
    try {
      const power = await readPower(this.nmcliPrinter, this.ownerForPrinter(), () => this.readDevicePower())
      if (!onPrinter() || revision !== this.revision) return
      this.powered = power
    } catch {
      if (!onPrinter() || revision !== this.revision) return
    }
    if (this.powered !== false) {
      this.fetchDevices()
      this.startPolling()
    }
  }

  async toggleDevice (next: boolean) {
    if (this.locked || this.toggling || this.joining || this.powered === null || next === this.powered) return
    const revision = ++this.revision
    const onPrinter = this.onPrinterNow()
    this.stopPolling()
    this.nmcliOwner.drop()
    this.nmcliOwner = new NmcliOwner()
    this.toggling = true
    this.powered = next
    this.fetching = false
    this.wifiError = ''
    this.refusal = null
    try {
      const options = { timeout: 75000 }
      await this.aux(() => next
        ? this.auxApi.wifi.wifiDeviceUpWifiDeviceUpPost(options)
        : this.auxApi.wifi.wifiDeviceDownWifiDeviceDownPost(options))
      if (!onPrinter() || revision !== this.revision) return
      // Bypass shared entry reads: confirmation must start after the command.
      const actual = await this.readDevicePower()
      if (!onPrinter() || revision !== this.revision) return
      if (actual !== next) {
        this.powered = !next
        this.wifiError = 'The printer did not confirm the Wi-Fi change. Try again.'
        return
      }
      this.refresh()
      if (!next && !this.remote) setWifiCurrent('')
    } catch (error) {
      if (!onPrinter() || revision !== this.revision) return
      this.powered = !next
      if (!this.takePermissionRefusal(error)) this.wifiError = 'Could not switch Wi-Fi. Check the connection and try again.'
    } finally {
      if (onPrinter() && revision === this.revision) {
        this.toggling = false
        if (this.powered) {
          this.fetchDevices(next)
          this.startPolling()
        }
      }
    }
  }

  // Lifecycle
  mounted () {
    clearOnLeave(this, () => {
      this.pageGeneration++
      this.showPasswordDialog = false
      this.password = ''
      this.showKey = false
      this.plainAsk = null
    })
    this.visibilityHandler = () => this.onVisibilityChange()
    document.addEventListener('visibilitychange', this.visibilityHandler)
    this.openDevice()
    if (!this.notSetUp && this.joinRule === undefined) refreshGatePermissions(this.remote)
  }

  beforeDestroy () {
    this.dropSecondLook()
    this.revision++
    this.destroyed = true
    this.nmcliOwner.drop()
    if (this.visibilityHandler) document.removeEventListener('visibilitychange', this.visibilityHandler)
    this.stopPolling()
  }

  // The 5 s poll runs only while the tab is visible and on the printer's own
  // network: every tick costs the printer an nmcli scan, and the panel never
  // takes printer compute. Over Bluetooth or Muon3D it scans on open and on the
  // Search again button only, and it stops once the route has said it can't help.
  private startPolling () {
    if (this.powered === false || this.toggling || this.destroyed || this.intervalId || document.visibilityState === 'hidden' || this.remote || this.routeProblem) return
    this.intervalId = setInterval(() => this.fetchDevices(), 5000)
  }

  private stopPolling () {
    if (this.intervalId) clearInterval(this.intervalId)
    this.intervalId = null
  }

  private visibilityHandler: (() => void) | null = null

  onVisibilityChange () {
    if (document.visibilityState === 'hidden') {
      this.stopPolling()
    } else if (!this.intervalId) {
      this.fetchDevices()
      this.startPolling()
    }
  }

  fetching: boolean = false

  // Fetch and mark known SSIDs
  async fetchDevices (force = false, second = false) {
    const revision = this.revision
    const onPrinter = this.onPrinterNow()
    if (this.powered === false || this.toggling || this.fetching || this.locked || this.joining || this.joinCheck?.phase === 'checking') return
    this.fetching = true
    // A poll after a failure leaves what is said alone, so it neither flickers nor is read out again.
    if (force) this.scanState = 'loading'
    if (force) this.dropSecondLook()
    try {
      const scan = () => this.aux(() => withDeadline(this.auxApi.wifi.wifiScanWifiScanGet(true, force ? { params: { force: true } } : undefined), this.remote ? SCAN_DEADLINE_MS : LAN_SCAN_DEADLINE_MS), { delays: SCAN_BUSY_DELAYS_MS })
      const res = await (force ? scan() : readScan(this.nmcliPrinter, this.ownerForPrinter(), scan))
      if (!onPrinter() || revision !== this.revision) return
      if (force) this.wifiError = ''
      this.takeScan(res.data ?? [], second)
      this.scanState = 'answered'
      // The rail's bottom line reads the same answer (KAN-9221): no second ask.
      const inUse = (res.data ?? []).find(n => n.in_use)
      if (!this.remote && inUse) setWifiCurrent(inUse.ssid || '')
      this.routeProblem = null
      const lost = this.joinCheck
      if (lost?.phase === 'lost') {
        // The printer answers again, after its join deadline: it is wherever the scan says.
        this.joinCheck = null
        this.settleJoin(lost.ssid, (res.data.find(n => n.in_use)?.ssid || '').trim())
      }

      // —— CHANGED: “first-come” ordering now tracked by SSID (after grouping) ——
      const groups = this.groupedNetworks // NEW
      const current = new Set(groups.map(g => g.ssid)) // NEW
      const bySignal = [...groups].sort((a, b) => b.signal - a.signal)
      for (const net of bySignal) {
        if (!this.wifiOrder.includes(net.ssid)) {
          this.wifiOrder.push(net.ssid)
        }
      }
      this.wifiOrder = this.wifiOrder.filter(ssid => current.has(ssid))
      // ————————————————————————————————————————————————————————————————

      // Which of them are saved comes after: a slow or lost answer must not hold the list back (KAN-12699).
      await this.updateKnownSsids()
      if (!onPrinter() || revision !== this.revision) return
      // A scan that missed the printer's own network is not "on none": only the printer's own word is (KAN-12957).
      if (this.remote || inUse) { /* said above, or not asked for here */ } else if (this.place === 'unnamed') forgetWifiCurrent()
      else if (this.place !== null) setWifiCurrent(this.currentName)
    } catch (e: any) {
      if (!onPrinter() || revision !== this.revision) return
      if (isBusy(e) || isDropped(e)) {
        // Still busy after the retries: keep the list, the next scan asks again.
        if (!this.wifi_available_networks.length) this.scanState = 'failed'
        this.fetching = false
        return
      }
      if (force && this.remote && e?.response?.status === 400) {
        // An older muon-link rejects the force flag. Fall back once to its regular scan.
        this.fetching = false
        await this.fetchDevices()
        return
      }
      this.scanState = 'failed'
      if (force) this.wifiError = 'Could not search for networks. Try again.'
      if (this.remote) this.routeProblem = managedNetworkProblem(e)
      if (this.routeProblem) this.stopPolling()
      if (e?.response?.status === 403 && !this.routeProblem) this.$store.dispatch('protection/onRefused')
    }
    this.fetching = false
  }

  /** Puts a scan's networks on the page, and looks once more where nothing polls and the list can't be whole. */
  private takeScan (found: DeviceWifi[], second: boolean) {
    const names = new Set(found.map(n => n.ssid))
    // The second look adds to the first: each can miss what the other heard. A search somebody asked for replaces both.
    this.wifi_available_networks = second
      ? [...found, ...this.wifi_available_networks.filter(n => !names.has(n.ssid)).map(n => ({ ...n, in_use: false }))]
      : found
    const inUse = found.find(n => n.in_use)
    if (inUse) this.current = { ssid: (inUse.ssid || '').trim() || HIDDEN_NAME }
    if (!this.remote || this.lookedTwice || (inUse && found.length > 2)) return
    this.lookedTwice = true
    this.secondLook = setTimeout(() => { this.secondLook = null; this.fetchDevices(false, true) }, SECOND_LOOK_MS)
  }

  /**
   * The first word on which network the printer is on. Beside the queue, not in it: the scan behind it must not wait for
   * an answer that may be lost (KAN-12699), and one more call is within what the printer takes. Asked again after the scan.
   */
  private async readCurrentFirst () {
    const revision = this.revision
    const onPrinter = this.onPrinterNow()
    try {
      const { data } = await withDeadline(this.auxApi.wifi.wifiSavedWifiSavedGet(), SAVED_DEADLINE_MS)
      if (!onPrinter() || revision !== this.revision || this.current !== null || !Array.isArray(data)) return
      this.knownSsids = new Set(data.map(p => (p.name || '').trim()))
      this.takeSaved(data)
    } catch { /* not known yet: the scan, and the read after it, say */ }
  }

  /**
   * The printer's saved networks name the interface each is active on, read without a scan: that is the network it is on
   * now (KAN-12957).
   */
  private takeSaved (saved: Array<{ name?: string | null, device?: string | null }>) {
    const active = saved.find(p => /^wl/.test(p.device ?? '') && p.name)
    this.current = active ? { ssid: (active.name as string).trim() } : 'none'
  }

  /** A printer that can't name its network another way: a scan that lists none in use is all there is to go by. */
  private scanIsAll () {
    if (this.scanState === 'answered' && !this.wifi_available_networks.some(n => n.in_use)) this.current = 'none'
  }

  /**
   * Which scanned networks the printer has saved. One `GET /wifi/saved` per
   * poll answers it for all of them. A printer without that route (404, once)
   * is asked per SSID instead, at most once each for the page session.
   */
  async updateKnownSsids () {
    const revision = this.revision
    const onPrinter = this.onPrinterNow()
    useWifiProbeFor(`${this.remote ? 'remote' : 'local'} ${this.auxApi.basePath?.() ?? ''} ${cloudState.activePrinterId ?? ''}`)
    if (!wifiProbe.savedUnsupported) {
      try {
        const res = await this.aux(() => withDeadline(this.auxApi.wifi.wifiSavedWifiSavedGet(), SAVED_DEADLINE_MS))
        if (!onPrinter() || revision !== this.revision) return
        const saved = Array.isArray(res.data) ? res.data : []
        this.knownSsids = new Set(saved.map(p => (p.name || '').trim()))
        const unnamed = this.current === 'unnamed'
        this.takeSaved(saved)
        // A network left out of the lists: only the device itself can say that the printer has left it.
        if (unnamed && this.current === 'none') {
          this.current = 'unnamed'
          if (!this.remote) await this.readDevicePower().catch((): null => null)
        }
        return
      } catch (e: any) {
        if (!onPrinter() || revision !== this.revision || e?.response?.status !== 404) return // transient: keep what we know
        this.scanIsAll()
        if (this.remote) return // no per-SSID route there
        wifiProbe.savedUnsupported = true
      }
    }
    this.scanIsAll()
    if (wifiProbe.showUnsupported || this.remote) return
    for (const net of this.wifi_available_networks) {
      const ssid = (net.ssid || '').trim()
      if (!ssid || this.knownSsids.has(ssid) || wifiProbe.asked.has(ssid)) continue
      wifiProbe.asked.add(ssid)
      try {
        await this.aux(() => withDeadline(this.auxApi.wifi.getDetailsWifiShowGet(ssid), SAVED_DEADLINE_MS))
        if (!onPrinter() || revision !== this.revision) return
        this.knownSsids = new Set(this.knownSsids).add(ssid)
      } catch (e: any) {
        if (!onPrinter() || revision !== this.revision) return
        if (isDropped(e)) {
          wifiProbe.asked.delete(ssid) // never asked: the next card asks
          return
        }
        // A 404 naming the profile: not saved. A bare "Not Found" may be a gateway's:
        // only the printer's own openapi.json lacking /wifi/show means it has no such route.
        const absent = routeMissing(e) && await this.showRouteAbsent()
        if (!onPrinter() || revision !== this.revision) return
        if (absent) {
          wifiProbe.showUnsupported = true
          return
        }
      }
    }
  }

  /** The printer's openapi.json answers, and lists no /wifi/show. False when it can't be read. */
  async showRouteAbsent (): Promise<boolean> {
    try {
      const paths = (await this.auxApi.openapi()).data?.paths
      return !!paths && typeof paths === 'object' && !('/wifi/show' in paths)
    } catch {
      return false
    }
  }

  // NEW: one row per SSID with merged details
  get groupedNetworks (): AggWifi[] {
    const bySsid = new Map<string, AggWifi & { _chans: Set<string>, _freqs: Set<string> }>()
    for (const n of this.wifi_available_networks) {
      // Hidden networks are left out, unless this is the one the printer is on: that is shown, as connected.
      const ssid = (n.ssid || '').trim() || (n.in_use ? HIDDEN_NAME : '')
      if (!ssid) continue

      const isSecured = !!(n.security && !/^\s*open\s*$/i.test(n.security))
      if (!bySsid.has(ssid)) {
        bySsid.set(ssid, {
          ...n,
          ssid, // normalized
          in_use: !!n.in_use,
          signal: n.signal,
          rate: n.rate,
          security: isSecured ? n.security : '', // empty => “unsecured” label
          chanList: String(n.chan),
          freqList: String(n.freq),
          _chans: new Set([String(n.chan)]),
          _freqs: new Set([String(n.freq)])
        } as any)
      } else {
        const g = bySsid.get(ssid)!
        g.in_use = g.in_use || !!n.in_use
        // Prefer any secured label over “open”
        if (isSecured && (!g.security || /^\s*open\s*$/i.test(g.security))) {
          g.security = n.security
        }
        if (n.signal > g.signal) g.signal = n.signal
        if (n.rate > g.rate) g.rate = n.rate
        g._chans.add(String(n.chan))
        g._freqs.add(String(n.freq))
      }
    }

    // finalize readable lists
    for (const g of bySsid.values()) {
      g.chanList = Array.from(g._chans).join(', ')
      g.freqList = Array.from(g._freqs).join(', ')
      delete (g as any)._chans
      delete (g as any)._freqs
    }
    return Array.from(bySsid.values())
  }

  // Sorting
  get sortedNetworks (): AggWifi[] {
    const groups = this.groupedNetworks
    const connectedSsid = groups.find(n => n.in_use)?.ssid ?? null
    const map = new Map(groups.map(n => [n.ssid, n]))
    const others = this.wifiOrder
      .filter(ssid => map.has(ssid) && ssid !== connectedSsid)
      .map(ssid => map.get(ssid)!)

    return connectedSsid && map.has(connectedSsid)
      ? [map.get(connectedSsid)!, ...others]
      : others
  }

  // Signal icon logic
  private getSignalLevel (signal: number): 1 | 2 | 3 | 4 {
    if (signal >= 75) return 4
    if (signal >= 50) return 3
    if (signal >= 25) return 2
    return 1
  }

  getWifiIconName (net: DeviceWifi): string {
    const lvl = this.getSignalLevel(net.signal)
    if (net.in_use) return `$wifi-strength-${lvl}`
    const sec = net.security?.toLowerCase() || ''
    const lockSuffix = (!sec || sec.includes('open')) ? '' : '-lock'
    return `$wifi-strength-${lvl}${lockSuffix}`
  }

  getSignalColor (signal: number): string {
    const lvl = this.getSignalLevel(signal)
    return lvl === 4 ? 'green' : lvl === 3 ? 'lime' : lvl === 2 ? 'orange' : 'red'
  }

  // Existing menu toggle
  openMenu (ssid: string) {
    Object.keys(this.menuOpen).forEach(k => {
      if (k !== ssid) this.menuOpen[k] = false
    })
    this.$set(this.menuOpen, ssid, true)
  }

  // Unchanged signature *usage*, but pass SSID now
  onNetworkClick (network: DeviceWifi) {
    if (network.in_use) {
      this.openMenu(network.ssid) // CHANGED (was network.bssid)
    } else if (!this.joinElsewhere) {
      this.rememberOpener()
      this.selectedNetwork = network
      // Always ask first. From the LAN, the printer leaves the network this
      // page reaches it on. On the hotspot it shares one radio, so joining a
      // network on another channel moves the hotspot and drops this phone.
      this.showWarningDialog = true
    }
  }

  /** "Try again": a scan already running answers it. */
  retryList () {
    if (this.fetching) {
      this.scanState = 'loading'
      return
    }
    return this.fetchDevices(true)
  }

  private rememberOpener () {
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }

  openManualDialog () {
    if (this.joinElsewhere) return
    this.rememberOpener()
    this.manualName = ''
    this.manualError = null
    this.showManualDialog = true
  }

  /** A name typed by hand goes the same way as one picked from the list: the warning, the password, then the join. */
  useTypedName () {
    const ssid = this.manualName.trim()
    const bytes = new TextEncoder().encode(ssid).length
    if (!bytes || bytes > 32) {
      this.manualError = 'A network name is 1 to 32 characters.'
      return
    }
    this.showManualDialog = false
    this.selectedNetwork = { ssid, security: 'WPA', typed: true } as PickedNetwork
    this.showWarningDialog = true
  }

  acceptWarning_loading = false
  async acceptWarning () {
    this.acceptWarning_loading = true
    this.showWarningDialog = false
    try {
      await this.promptOrConnect()
    } catch {

    }
    this.acceptWarning_loading = false
  }

  async promptOrConnect () {
    if (!this.selectedNetwork) return
    const sec = this.selectedNetwork.security?.toLowerCase() || ''
    if (this.knownSsids.has(this.selectedNetwork.ssid)) {
      // A saved network joins by POST /wifi/connect with no password. The old
      // /wifi/up is panel-only on a printer with MuonOS #492.
      this.password = ''
      await this.connectToSelected()
      this.refresh()
      await this.fetchDevices()
    } else if (!sec || sec.includes('open')) {
      this.connectToSelected()
    } else {
      this.password = ''
      this.showPasswordDialog = true
    }
  }

  /**
   * The dialog's Connect. An empty password is sent as none: the printer then
   * uses the key it saved for the network, if it has one (a profile saved
   * under another name is not in knownSsids). A typed one must be a WPA key.
   */
  connectWithPassword () {
    if (this.password && !validPsk(this.password)) {
      this.passwordError = this.$t('app.wifi.join.invalid_password').toString()
      return
    }
    this.passwordError = null
    return this.connectToSelected()
  }

  /** The network Control's printer is called, for a sentence. */
  get printerLabel (): string {
    const instance = this.$store.getters['config/getCurrentInstance'] as { name?: string } | null | undefined
    return instance?.name || this.hostname || 'the printer'
  }

  async connectToSelected () {
    if (!this.selectedNetwork) return
    const { ssid, typed } = this.selectedNetwork
    const sec = this.selectedNetwork.security?.toLowerCase() || ''
    // An open network takes no password, whatever was typed for another one.
    const body: JoinBody = { ssid, password: (!sec || sec.includes('open')) ? undefined : (this.password || undefined) }
    // A typed name that a scan did not list may be one the network does not broadcast.
    if (typed && !this.wifi_available_networks.some(n => n.ssid === ssid)) body.hidden = true
    this.password = ''
    this.passwordError = null
    this.showPasswordDialog = false
    // A password over a connection that is not encrypted: ask first, every time (KAN-12698). Over Bluetooth or Muon3D
    // the request is encrypted whatever address the Aux client still holds.
    const base = this.auxApi.basePath?.()
    if (body.password && !this.remote && unencrypted(base)) {
      const url = new URL(`${base}/wifi/connect`, window.location.href).href
      const printer = this.nmcliPrinter
      const blocked = browserForbidsPlain()
      const page = this.pageGeneration
      const verdict = blocked ? 'match' : await this.whoIsAt(url)
      if (page !== this.pageGeneration || this.destroyed || this.remote || this.nmcliPrinter !== printer || this.auxApi.basePath?.() !== base) return
      if (verdict === 'mismatch' || verdict === 'refused') {
        EventBus.$emit(`${DIFFERENT_PRINTER_LINE} The password was not sent.`, { type: 'error', timeout: 8000 })
        return
      }
      this.plainAsk = { body, url, printer, blocked, unconfirmed: verdict !== 'match' }
      return
    }
    await this.join(body, () => this.auxApi.wifi.wifiConnectWifiConnectPost(body))
  }

  /** Who answers where a password would go. The page's own origin is the printer that served it. */
  private async whoIsAt (url: string) {
    const origin = new URL(url).origin
    const instance = this.$store.getters['config/getCurrentInstance'] as { endpointId?: string } | null | undefined
    const { verdict } = await verifyLocalIdentity(origin, [instance?.endpointId])
    // The page's own origin is the printer that served it: only an answer naming another printer speaks against it.
    if (origin === window.location.origin) return verdict === 'mismatch' ? 'mismatch' : 'match'
    return verdict
  }

  /** The printer takes only its set-up now. */
  private takeNotYet (err: unknown): boolean {
    const r = classifyRefusal(err)
    if (r.kind !== 'not-yet') return false
    notePrinterNotYet(this.$store.state?.config?.apiUrl ?? '', r.reason)
    return true
  }

  /** The person said "Send anyway": this one join goes out, once, to the printer the question was about. */
  async sendPlainly () {
    const ask = this.plainAsk
    this.plainAsk = null
    if (!ask || ask.blocked) return
    const page = this.pageGeneration
    const same = () => page === this.pageGeneration && !this.destroyed && !this.remote && this.nmcliPrinter === ask.printer &&
      new URL(`${this.auxApi.basePath?.()}/wifi/connect`, window.location.href).href === ask.url
    if (!same()) return
    // Asked again here, in the join's turn and right before the send: a scan ahead of it may take a long time,
    // and an address can become another printer's meanwhile.
    const send = async () => {
      const verdict = await this.whoIsAt(ask.url)
      if (verdict === 'mismatch' || verdict === 'refused') throw new NotSent(`${DIFFERENT_PRINTER_LINE} The password was not sent.`)
      if (verdict !== 'match' && !ask.unconfirmed) throw new NotSent(`${unconfirmedText(this.printerLabel)} The password was not sent.`)
      if (!same()) throw new NotSent('Control moved to another connection. The password was not sent.')
      return postPlain(ask.url, ask.body)
    }
    await this.join(ask.body, send, [])
  }

  private async join (body: JoinBody, send: () => Promise<{ data?: unknown }>, delays?: number[]) {
    const ssid = body.ssid
    const previous = this.wifi_available_networks.find(n => n.in_use)?.ssid?.trim() || null
    // The 75 s window runs from the attempt that is actually sent: not from the
    // wait in the queue, nor from a 409 that was asked again.
    let sentAt = Date.now()
    const page = this.pageGeneration
    const owner = this.ownerForPrinter()
    // The answer of a join sent for a card that has since gone, or a printer it has left, is nobody's.
    const stale = () => this.destroyed || owner.dropped || owner !== this.nmcliOwner
    // The join waits for any scan in flight (the queue), and no scan starts until it is answered.
    this.joining = true
    this.stopPolling()
    try {
      const res = await this.aux(() => {
        if (page !== this.pageGeneration && body.password) throw new NmcliDropped()
        sentAt = Date.now()
        return withDeadline(send(), JOIN_POST_TIMEOUT_MS)
      }, delays ? { delays } : {})
      if (stale()) return
      this.joining = false
      this.startPolling()
      const restored = restoredFrom(res?.data)
      if (restored) {
        EventBus.$emit(this.$t('app.wifi.msg.connect.restored', { ssid, previous: restored.previous }).toString(), { type: 'error', timeout: 8000 })
        await this.fetchDevices()
        return
      }
      this.joined(ssid)
      await this.fetchDevices()
    } catch (err: any) {
      if (stale()) return
      this.joining = false
      if (isDropped(err)) return
      if (err instanceof NotSent) {
        EventBus.$emit(err.message, { type: 'error', timeout: 8000 })
        this.startPolling()
        return
      }
      if (linkDropped(err)) {
        await this.settleDroppedJoin(ssid, previous, sentAt, stale)
        return
      }
      const problem = this.remote ? managedNetworkProblem(err) : null
      if (problem) {
        this.routeProblem = problem
      } else if (this.takePermissionRefusal(err)) {
        // The store refused this caller; the notice says who may.
      } else if (this.takeNotYet(err)) {
        // The printer is new: the notice says where a network is joined now.
      } else if (isPanelOnlyRefusal(err)) {
        // An owner can turn AUX_NETWORK_STRICT on, and then /wifi/connect is refused too. From now on it is said beforehand.
        refusedHere.join = true
        EventBus.$emit(panelOnlyMessage('join a network'), { type: 'error', timeout: 8000 })
      } else {
        EventBus.$emit(`${this.$t('app.wifi.msg.connect.error')} ${this.errorText(err)}`, { type: 'error', timeout: 5000 })
      }
      this.startPolling()
    }
  }

  /** The printer's words for a failure; never its raw "busy" text, which only means "ask again later". */
  errorText (err: unknown): string {
    return isBusy(err) ? this.$t('app.wifi.msg.busy').toString() : moonrakerErrorMessage(err)
  }

  private joined (ssid: string) {
    this.testedSsids.delete(ssid) // now saved: the fallback may ask once more
    EventBus.$emit(this.$t('app.wifi.msg.connect.success') + ' ' + ssid, { type: 'success', timeout: 2000 })
  }

  /**
   * The join's answer never came: the switch can drop the link. Ask the printer
   * where it is until it has had time to join or go back, with the 5 s rescan
   * paused so no scan competes with the join for nmcli.
   */
  async settleDroppedJoin (ssid: string, previous: string | null, sentAt: number, stale: () => boolean = () => this.destroyed) {
    this.joinCheck = { ssid, previous, phase: 'checking' }
    this.stopPolling()
    const check = await confirmJoin(
      ssid,
      async () => (await this.aux(() => withDeadline(this.auxApi.wifi.wifiCurrentWifiCurrentGet(), JOIN_PROBE_TIMEOUT_MS))).data,
      { since: sentAt, wanted: () => !stale() }
    )
    if (stale()) return
    if (check.outcome === 'unknown') {
      this.joinCheck = { ssid, previous, phase: 'lost' }
    } else {
      this.joinCheck = null
      this.settleJoin(ssid, check.current)
    }
    this.startPolling()
    // Not at once when it is still unknown: a scan answered now would clear this note in the same tick it appears.
    if (check.outcome !== 'unknown') await this.fetchDevices()
  }

  /** The printer, past its join deadline, is on `current` ('' for none). */
  private settleJoin (ssid: string, current: string) {
    if (current === ssid.trim()) this.joined(ssid)
    else if (current) EventBus.$emit(this.$t('app.wifi.msg.connect.not_joined', { ssid, current }).toString(), { type: 'error', timeout: 8000 })
    else EventBus.$emit(this.$t('app.wifi.msg.connect.not_joined_offline', { ssid }).toString(), { type: 'error', timeout: 8000 })
  }

  get joinCheckText (): string {
    const check = this.joinCheck
    if (!check) return ''
    if (check.phase === 'checking') return this.$t('app.wifi.join.checking', { ssid: check.ssid }).toString()
    return check.previous
      ? this.$t('app.wifi.join.lost', { ssid: check.ssid, previous: check.previous }).toString()
      : this.$t('app.wifi.join.lost_no_previous', { ssid: check.ssid }).toString()
  }

  // Existing disconnect & forget
  get disconnectIsPanelOnly (): boolean {
    return routeFor('disconnect', refusedHere).kind === 'panel'
  }

  readonly panelOnlyNote = PANEL_ONLY_NOTE

  async disconnect () {
    try {
      const resp = await this.aux(() => this.auxApi.wifi.wifiDisconnectWifiDisconnectPost())
      if (resp.status === 200) {
        this.noteLeft()
        await this.fetchDevices()
      }
    } catch (err: any) {
      if (isDropped(err)) return
      const problem = this.remote ? managedNetworkProblem(err) : null
      if (problem) {
        this.routeProblem = problem
      } else if (this.takePermissionRefusal(err)) {
        // The store refused this caller: not a panel-only printer, so refusedHere stays as it was.
      } else if (this.takeNotYet(err)) {
        // As above.
      } else if (isPanelOnlyRefusal(err)) {
        // No open route does this job: it is the printer's screen now.
        refusedHere.disconnect = true
        EventBus.$emit(panelOnlyMessage('disconnect from a network'), { type: 'error', timeout: 8000 })
      } else {
        EventBus.$emit(`${this.$t('app.wifi.msg.disconnect.error')} ${this.errorText(err)}`, { type: 'error', timeout: 5000 })
      }
    }
    this.disconnectConfirmDialog = false
  }

  // -- for the page: what each row says -------------------------------------

  /** In the quick menu, the network it's on and the three strongest others. */
  get shownNetworks (): AggWifi[] {
    return this.compact ? this.sortedNetworks.slice(0, 4) : this.sortedNetworks
  }

  /** The page lists the networks it is not on: the one it is on has its own place above the list. */
  get otherNetworks (): AggWifi[] {
    return this.sortedNetworks.filter(n => !n.in_use && n.ssid !== this.currentName)
  }

  get connectedNetwork (): AggWifi | null {
    return this.sortedNetworks.find(n => n.in_use) ?? null
  }

  /** A hidden network has no name to forget or to join by, only to leave. */
  isHidden (network: DeviceWifi): boolean {
    return network.ssid === HIDDEN_NAME && !this.knownSsids.has(HIDDEN_NAME)
  }

  /** What the row says under its name, in sight: the channel, the speed and the frequency. */
  detail (network: AggWifi): string {
    const chan = network.chanList || network.chan
    const freq = network.freqList || network.freq
    return [chan ? `channel ${chan}` : '', network.rate ? `${network.rate} Mbps` : '', freq ? `${freq} MHz` : ''].filter(Boolean).join(' · ')
  }

  /** The IPv4 address of the Wi-Fi interface, from the computer's own report. */
  get wifiIp (): string {
    const network = (this.$store.getters['server/getSystemInfo'] as { network?: Record<string, { ip_addresses?: Array<{ family?: string, address?: string }> }> } | null)?.network
    return interfaceIp(network, ['wlan', 'wl'])?.ip ?? ''
  }

  get hostname (): string {
    return (this.$store.state?.printer?.printer?.info?.hostname as string | undefined) ?? ''
  }

  signalText (signal: number): string {
    return signalWord(signal)
  }

  signalLevel (signal: number): number {
    return this.getSignalLevel(signal)
  }

  rowState (network: AggWifi): string {
    if (network.in_use) return 'Connected'
    if (this.knownSsids.has(network.ssid)) return 'Saved · joins without a password'
    return network.security ? network.security : 'Open'
  }

  /** 2.4 GHz, 5 GHz, or both, from the access points heard under this name. */
  band (network: AggWifi): string {
    const freqs = String(network.freqList || network.freq).split(',').map(f => Number(f.trim())).filter(f => f > 0)
    const bands = new Set(freqs.map(f => (f < 3000 ? '2.4' : f < 5925 ? '5' : '6')))
    return bands.size ? `${[...bands].sort().join(' & ')} GHz` : ''
  }

  networkFacts (network: AggWifi): string {
    return [
      `Security: ${network.security || 'open'}`,
      `signal ${network.signal}%`,
      `${network.rate} Mbps`,
      `channel ${network.chanList || network.chan}`,
      `${network.freqList || network.freq} MHz`
    ].join(' · ')
  }

  /**
   * Forgetting asks first. For the network this page is reached over, it
   * says what that costs: the page may be lost, and the printer leaves the network.
   */
  async forgetConfirm (network: DeviceWifi) {
    const text = network.in_use
      ? 'You may lose this page, and the printer will drop off this network. It will not rejoin it by itself until you join it again.'
      : 'The printer will not join it by itself any more. You can join it again with its password.'
    const yes = await this.$confirm(text, { title: `Forget ${network.ssid}?`, buttonTrueText: 'Forget', danger: true })
    if (yes) await this.forget(network)
  }

  async forget (network: DeviceWifi) {
    try {
      await this.aux(() => this.auxApi.wifi.wifiForgetWifiForgetDelete(network.ssid))
      this.knownSsids.delete(network.ssid)
      this.testedSsids.delete(network.ssid)
      if (network.in_use) this.noteLeft()
      await this.fetchDevices()
    } catch (e) {
      if (isDropped(e)) return
      console.error('Forget failed', e)
      const problem = this.remote ? managedNetworkProblem(e) : null
      if (problem) this.routeProblem = problem
      else if (!this.takePermissionRefusal(e)) EventBus.$emit(`Could not forget ${network.ssid}. ${this.errorText(e)}`, { type: 'error', timeout: 5000 })
    }
  }
}
</script>

<style lang="scss" scoped>
  .wf {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
    padding: 20px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  // On the page the card is not a box: its tiles sit in the page's grid.
  .wf--page {
    display: contents;
  }

  .wf__now {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .wf__now-ico {
    width: 48px;
    height: 48px;
    background: var(--m3d-accent-soft);
    color: var(--m3d-accent);
  }

  .wf__now-name {
    overflow-wrap: anywhere;
    font-size: 24px;
    font-weight: 700;
  }

  .wf__kv {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px 16px;
    margin: 0;

    dt {
      color: var(--m3d-text-muted);
      font-size: 12px;
    }

    dd {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
  }

  .wf__mono {
    font-family: var(--m3d-font-mono, monospace);
  }

  .wf__now-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .wf__empty {
    padding: 12px 0;
  }

  .wf__net .srow__act {
    gap: 16px;
  }

  // The connected network is the tinted top row of the same card; the others sit under it.
  .wf__connected--on {
    padding: 14px 16px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--m3d-accent) 12%, var(--m3d-surface-2));
  }

  .wf__search {
    text-align: right;
  }

  .wf__group-title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .wf__found {
    color: var(--m3d-text-subtle);
    font-size: 12px;
    font-weight: 500;
  }

  .wf__detail {
    color: var(--m3d-text-subtle);
  }

  .wf__net .wf__bars {
    width: 24px;
    height: 20px;
  }

  .wf--compact {
    gap: 6px;
    padding: 4px 0;
    border-radius: 0;
    background: transparent;

    .wf__titles h2 {
      font-size: 14px;
    }

    .wf__row {
      min-height: 44px;
    }

    .wf__name b {
      font-size: 14px;
    }
  }

  .wf__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .wf__titles {
    min-width: 0;

    h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 600;
    }

    p {
      margin: 2px 0 0;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .wf__refresh {
    display: inline-flex;
    padding: 8px;
    border-radius: 10px;
    color: var(--m3d-text-muted);

    &:hover:not(:disabled) {
      background: var(--m3d-surface-2);
      color: var(--m3d-text);
    }

    &:disabled {
      opacity: 0.45;
    }
  }

  .wf__note {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .wf__note--warn {
    padding: 10px 12px;
    border-left: 3px solid var(--m3d-warning);
    color: inherit;
  }

  .wf__note--warn p,
  .wf__note--warn ol {
    margin: 0;
  }

  .wf__note--pad {
    padding: 12px 4px;
  }

  .wf__list {
    display: flex;
    flex-direction: column;

    > .wf__row + .wf__row {
      border-top: 1px solid var(--m3d-border);
    }
  }

  .wf__row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 56px;
  }

  .wf__row--on .wf__name b {
    color: var(--m3d-accent);
  }

  .wf__main {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 12px;
    min-width: 0;
    padding: 6px 0;
    color: var(--m3d-text);
    text-align: left;
  }

  .wf__bars {
    flex: none;
    width: 20px;
    height: 16px;

    rect {
      fill: var(--m3d-border-strong);
    }

    .wf__bar--on {
      fill: var(--m3d-text);
    }
  }

  .wf__name {
    display: flex;
    flex-direction: column;
    min-width: 0;

    b {
      overflow: hidden;
      font-size: 15px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    span {
      color: var(--m3d-text-muted);
      font-size: 12px;
    }
  }

  .wf__facts {
    flex: none;
    color: var(--m3d-text-subtle);
    font-size: 12px;
  }

  .wf__actions {
    display: inline-flex;
    flex: none;
    gap: 12px;
  }

  .wf__link {
    color: var(--m3d-accent);
    font-size: 13px;
    font-weight: 600;
  }

  .wf__link--danger {
    color: var(--m3d-danger);
  }

  .wf__dialog {
    @media (max-width: 359px) {
      padding-inline: 8px;
    }

    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 22px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);

    h3 {
      margin: 0;
      font-size: 18px;
    }

    p {
      margin: 0;
      color: var(--m3d-text-muted);
      font-size: 14px;
    }
  }

  .wf__buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;

    &--join {
      flex-direction: column-reverse;
    }
  }
</style>
