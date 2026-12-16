<template>
  <section
    :id="compact ? undefined : 'hotspot'"
    class="hs"
    :class="{ 'hs--compact': compact, 'stile stile--6 hs--page': !compact }"
    data-tid="hotspot-card"
  >
    <header class="hs__head">
      <div class="hs__titles">
        <h2>
          <frame-icon
            v-if="!compact"
            name="bolt"
            class="hs__ico"
          />
          Hotspot
        </h2>
        <p v-if="compact && deviceStatus && apCredentials && !locked">
          {{ apState ? 'On' : 'Off' }} · {{ apCredentials.ssid }}{{ apCredentials.security_enabled === false ? ' · open' : '' }}
        </p>
      </div>
      <span
        v-if="!remote && hotspotOffIsPanelOnly && apState"
        class="hs__note"
        data-tid="hotspot-off-panel"
      >{{ panelOnlyNote }}</span>
      <div
        v-else-if="remote && !deviceStatus && apCredentials && !compact && !locked"
        class="hs__pair"
        data-tid="hotspot-pair"
      >
        <button
          type="button"
          class="cbtn"
          :disabled="toggling || applying"
          data-tid="hotspot-turn-on"
          @click="requestRemoteToggle(true)"
        >
          Turn on
        </button>
        <button
          type="button"
          class="cbtn"
          :disabled="toggling || applying"
          data-tid="hotspot-turn-off"
          @click="requestRemoteToggle(false)"
        >
          Turn off
        </button>
      </div>
      <toggle-switch
        v-else-if="!remote || deviceStatus"
        :value="apState"
        label="Hotspot on"
        :disabled="locked || !apCredentials || !deviceStatus || toggling"
        data-tid="hotspot-switch"
        @input="requestToggle()"
      />
    </header>

    <p
      v-if="!compact && !locked && !hotspotProblem"
      class="hs__note"
      data-tid="hotspot-help"
    >
      A network the printer makes itself, for when there is no Wi-Fi. Turning it on drops the current connection.
    </p>

    <protected-notice />
    <permission-refusal-notice
      :refusal="refusal"
      @dismiss="refusal = null"
    />
    <p
      v-if="hotspotProblem"
      class="hs__note"
      :data-problem="hotspotProblem.kind"
      data-tid="hotspot-route-problem"
    >
      {{ hotspotProblem.message }}
    </p>
    <p
      v-else-if="remote && !compact && !locked && apCredentials && !deviceStatus"
      class="hs__note"
      data-tid="hotspot-state-unknown"
    >
      {{ $t('app.wifi.state_unknown') }}
    </p>

    <div
      v-if="!locked && !compact && !hotspotProblem"
      class="hs__body"
      data-tid="hotspot-body"
    >
      <p
        v-if="!apCredentials"
        class="hs__note"
      >
        Reading the hotspot's settings…
      </p>
      <v-form
        v-else
        ref="apForm"
        v-model="formIsValid"
        :disabled="!editing || applying"
        lazy-validation
        class="hs__form"
        @submit.prevent="requestApplyChanges"
      >
        <v-text-field
          v-model="form.ssid"
          label="Name (SSID)"
          outlined
          dense
          hide-details="auto"
          :rules="ssidRules"
        />
        <div class="hs__row">
          <span>Needs a password</span>
          <toggle-switch
            :value="form.securityEnabled"
            label="Needs a password"
            :disabled="!editing || applying"
            data-tid="hotspot-secured"
            @input="form.securityEnabled = $event"
          />
        </div>
        <v-text-field
          ref="passwordInput"
          v-model="form.password"
          :label="$t('app.general.label.password')"
          :type="passwordVisible ? 'text' : 'password'"
          :append-icon="passwordVisible ? '$eyeOff' : '$eye'"
          :rules="passwordRules"
          outlined
          dense
          hide-details="auto"
          :disabled="!form.securityEnabled || !editing || applying"
          @click:append.stop="passwordVisible = !passwordVisible"
        />
        <div class="hs__buttons">
          <button
            v-if="!editing"
            type="button"
            class="cbtn"
            :disabled="toggling || applying"
            data-tid="hotspot-edit"
            @click="toggleEditing"
          >
            Change the name or password
          </button>
          <template v-else>
            <button
              type="submit"
              class="cbtn cbtn--primary"
              :disabled="!isDirty || !formIsValid || applying"
              data-tid="hotspot-apply"
            >
              {{ $t('app.wifi.change') }}
            </button>
            <button
              type="button"
              class="cbtn cbtn--ghost"
              :disabled="applying"
              @click.stop="undoChanges"
            >
              {{ isDirty ? 'Undo' : 'Back' }}
            </button>
          </template>
        </div>
      </v-form>

      <div
        v-if="apCredentials && apState && !editing"
        class="hs__join"
      >
        <template v-if="QrValue">
          <qrcode-vue
            class="hs__qr"
            :value="QrValue"
            :size="120"
            render-as="svg"
          />
          <p>Scan to join the hotspot.</p>
          <p
            v-if="hotspotPassword && apCredentials.security_enabled !== false"
            class="hs__password"
            data-tid="hotspot-password"
          >
            Password: <b data-tid="hotspot-password-value">{{ hotspotPassword }}</b>
          </p>
        </template>
        <p v-else>
          {{ $t('app.wifi.hotspot_code_on_printer', { name: printerName }) }}
        </p>
      </div>
    </div>

    <div
      v-if="!compact && !locked && stations && stations.up"
      class="hs__people"
      data-tid="hotspot-devices"
    >
      <p
        v-if="autoOffLine"
        class="hs__autooff"
        data-tid="hotspot-auto-off"
      >
        <frame-icon
          name="clock"
          small
        />
        <span><b>{{ autoOffLine }}</b> when nobody is using it</span>
      </p>
      <h3
        v-if="!hasClients && deviceLine"
        class="hs__empty"
        data-tid="hotspot-devices-count"
      >
        {{ deviceLine }}
      </h3>
      <ul
        v-else-if="hasClients"
        class="hs__list"
        data-tid="hotspot-clients"
      >
        <li
          class="hs__client hs__client--head"
          aria-hidden="true"
        >
          <span />
          <span>Device</span>
          <span>IP</span>
          <span>MAC</span>
          <span>Connected</span>
          <span>Signal</span>
        </li>
        <li
          v-for="(c, i) in stations.clients"
          :key="`${c.mac}-${i}`"
          class="hs__client"
          data-tid="hotspot-client"
        >
          <span class="hs__dev-ico"><frame-icon :name="c.name ? 'phone' : 'help'" /></span>
          <span class="hs__name">
            <b :class="{ 'hs__unnamed': !c.name }">{{ c.name || 'Unnamed device' }}</b>
            <span
              v-if="c.you"
              class="hs__you"
              data-tid="hotspot-client-you"
            >This device</span>
          </span>
          <span
            class="hs__cell hs__mono hs__ip"
            data-tid="hotspot-client-ip"
          >{{ c.ip }}</span>
          <span
            class="hs__cell hs__mono hs__mac"
            data-tid="hotspot-client-mac"
          >{{ c.mac }}</span>
          <span
            class="hs__cell hs__conn"
            data-tid="hotspot-client-connected"
          >{{ c.connectedSeconds !== null ? `connected ${connectedFor(c.connectedSeconds)}` : '' }}</span>
          <span
            class="hs__cell hs__sig"
            data-tid="hotspot-client-signal"
          >
            <svg
              v-if="c.signalDbm !== null"
              class="hs__bars"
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
                :class="{ 'hs__bar--on': bar <= dbmLevel(c.signalDbm) }"
              />
            </svg>
            <span v-if="c.signalDbm !== null">{{ c.signalDbm }} dBm</span>
          </span>
        </li>
      </ul>
    </div>

    <v-dialog
      v-model="showToggleWarningDialog"
      max-width="420"
    >
      <div class="hs__dialog">
        <h3>{{ $t('app.wifi.modal.warning.title') }}</h3>
        <p data-tid="hotspot-warning-text">
          {{ warningMessage }}
        </p>
        <div class="hs__buttons hs__buttons--end">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            :disabled="toggling || applying"
            @click="showToggleWarningDialog = false"
          >
            {{ $t('app.general.btn.cancel') }}
          </button>
          <button
            type="button"
            class="cbtn cbtn--danger"
            :disabled="toggling || applying"
            @click="confirmToggle"
          >
            {{ $t('app.general.btn.Proceed') }}
          </button>
        </div>
      </div>
    </v-dialog>
    <v-dialog
      v-model="showChangeWarningDialog"
      max-width="420"
    >
      <div class="hs__dialog">
        <h3>{{ $t('app.wifi.modal.warning.title') }}</h3>
        <p data-tid="hotspot-warning-text">
          {{ warningMessage }}
        </p>
        <div class="hs__buttons hs__buttons--end">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            :disabled="toggling || applying"
            @click="showChangeWarningDialog = false"
          >
            {{ $t('app.general.btn.cancel') }}
          </button>
          <button
            type="button"
            class="cbtn cbtn--danger"
            :disabled="toggling || applying"
            @click="confirmApply"
          >
            {{ $t('app.general.btn.Proceed') }}
          </button>
        </div>
      </div>
    </v-dialog>
  </section>
</template>

<script lang="ts">
import { settingsPrinter } from '@/services/settings/printer'
import { Vue, Component, Prop, Watch } from 'vue-property-decorator'
import { useAuxApi } from '@/aux_api/useAuxApi'
import { PANEL_ONLY_NOTE, classifyRefusal, fallsBack, hotspotChangeBody, isPanelOnlyRefusal, panelOnlyMessage, refusedHere, routeFor } from '@/services/wifi/panel-only'
import type { RefusalKind } from '@/services/wifi/panel-only'
import PermissionRefusalNotice from './PermissionRefusalNotice.vue'
import type { APCredentials, Device } from '@/aux_api'
import QrcodeVue from 'qrcode.vue'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import i18n from '@/plugins/i18n'
import { useHotspotCheck } from '@/aux_api/useHotspotCheck'
import type { VForm } from '@/types'
import { EventBus } from '@/eventBus'
import { moonrakerErrorMessage } from '@/store/protection/helpers'
import { NmcliDropped, NmcliOwner, isDropped, nmcli } from '@/services/wifi/nmcli-queue'
import { isBusy } from '@/services/wifi/scan-retry'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { autoOffIn, connectedFor, dbmLevel, hotspotQrValue, hotspotState } from '@/services/hotspot/model'
import type { HotspotStations } from '@/services/hotspot/model'
import { startHotspotPoll } from '@/services/hotspot/poller'
import { readSecretAccess } from '@/services/hotspot/secret-access'
import { managedNetworkProblem } from '@/services/wifi/network-route'
import type { ManagedNetworkProblem } from '@/services/wifi/network-route'
import { remoteWarningKind } from '@/services/wifi/route-warning'

const { onHotspot } = useHotspotCheck()

@Component({
  directives: {
    square: {
      inserted (el: HTMLElement) {
        // measure → apply
        const update = () => {
          el.style.width = el.offsetHeight + 'px'
        }
        // run once
        update()
        // on window resize
        window.addEventListener('resize', update)
        // on parent-content resize (e.g. right card changes height)
        if ('ResizeObserver' in window) {
          const ro = new ResizeObserver(update)
          ro.observe(el.parentElement!)
          // stash so we can disconnect later
          ; (el as any).__ro__ = ro
        }
        // stash the listener so we can clean up
        (el as any).__sq__ = update
      },
      unbind (el: any) {
        window.removeEventListener('resize', el.__sq__)
        if (el.__ro__) el.__ro__.disconnect()
      }
    }
  },
  components: {
    QrcodeVue,
    ToggleSwitch,
    PermissionRefusalNotice
  }
})
export default class HotspotManagerCard extends Vue {
  /** The rail's quick menu: on or off and its name, without the form. */
  @Prop({ type: Boolean }) readonly compact?: boolean

  formIsValid: boolean = false

  get onHotspot () {
    return onHotspot.value
  }

  // MuonOS network protection is on and this browser has no identity, so
  // every hotspot request would be refused. The notice says so instead, and
  // polling waits until that changes.
  get locked (): boolean {
    return this.$store.getters['protection/isLocked']
  }

  // Protection came off while this card was open. The config it skipped
  // while locked is loaded now; the status poll only ever reads the state.
  /** The printer's words for a failure; never its raw "busy" text. */
  errorText (err: unknown): string {
    return isBusy(err) ? this.$t('app.wifi.msg.busy').toString() : moonrakerErrorMessage(err)
  }

  @Watch('locked')
  onLockedChanged (locked: boolean) {
    if (!locked) this.fetchConfig()
  }

  // Reached over Iroh: muon-link refuses every Aux request there, reads
  // included, and the owner decided remote callers may not change Wi-Fi
  // (setup spec 07 §3). The card makes no call and says so instead.
  get remote (): boolean {
    return printerTransportBinding.remote
  }

  /** Why this connection cannot show or change the hotspot, from the last answer; null when it can (or has not been asked). */
  hotspotProblem: ManagedNetworkProblem | null = null

  /** Over Bluetooth, muon-link has no device status: the stations list, when the printer has one, is the only word on whether it is up. */
  @Watch('stations')
  onStationsChanged (stations: HotspotStations | null) {
    if (!this.remote) return
    this.deviceStatus = stations
      ? { device: 'ap0', state: stations.up ? 'connected' : 'disconnected' } as Device
      : null
  }

  /** The text before a hotspot change: what this route loses. */
  get warningMessage (): string {
    const kind = remoteWarningKind(this.remote)
    return this.$t(kind ? `app.wifi.modal.warning.${kind}_message` : 'app.wifi.modal.warning.message').toString()
  }

  /** What a remote on/off choice asked for; null for the switch, which flips what it shows. */
  toggleTarget: boolean | null = null

  requestRemoteToggle (on: boolean) {
    this.toggleTarget = on
    this.showToggleWarningDialog = true
  }

  showToggleWarningDialog: boolean = false
  showChangeWarningDialog: boolean = false

  // “Request” methods show the warning dialog instead of immediately doing the thing
  requestToggle () {
    this.toggleTarget = null
    if (onHotspot.value || this.remote) {
      this.showToggleWarningDialog = true
    } else {
      // if not on hotspot, just toggle immediately
      this.confirmToggle()
    }
  }

  // “Confirm” methods perform the real action, then hide the dialog
  async confirmToggle () {
    this.showToggleWarningDialog = false
    const target = this.toggleTarget
    this.toggleTarget = null
    await this.changeHotspotState(target ?? !this.apState)
  }

  async requestApplyChanges () {
    // trigger Vuetify’s validation UI
    const form = this.$refs.apForm as VForm
    if (!form || !(form.validate() && this.isDirty)) return

    if (onHotspot.value || this.remote) {
      // on the hotspot, or reaching the printer over a managed route: warn first
      this.showChangeWarningDialog = true
    } else {
      // if not on hotspot, apply changes immediately
      await this.confirmApply()
    }
  }

  async confirmApply () {
    this.showChangeWarningDialog = false
    await this.applyChanges()
  }

  private auxApi = useAuxApi()

  /** This card's calls to this printer's nmcli queue; dropped when the card goes or the printer changes. */
  private nmcliOwner = new NmcliOwner()

  get nmcliPrinter (): string {
    return settingsPrinter(this.$store).key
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
    this.showToggleWarningDialog = false
    this.showChangeWarningDialog = false
    this.toggleTarget = null
    this.requestedApState = null
    this.toggling = this.applying = this.editing = this.apState = false
    this.refusal = this.hotspotProblem = this.deviceStatus = this.apCredentials = null
    this.delayedEditing = false
    this.form = { ssid: '', password: '', securityEnabled: true }
    this.original = { ...this.form }
    this.fetchConfig()
  }

  /** An nmcli-backed Aux call, in this printer's queue. */
  private aux<T> (call: () => Promise<T>, options: { delays?: number[] } = {}): Promise<T> {
    if (this.destroyed) return Promise.reject(new NmcliDropped())
    const owner = this.ownerForPrinter()
    const { current } = settingsPrinter(this.$store)
    return nmcli(() => current() ? call() : Promise.reject(new NmcliDropped()), { ...options, printer: this.nmcliOwnerPrinter, owner })
  }

  deviceStatus: Device | null = null
  apCredentials: APCredentials | null = null

  editing = false
  applying = false

  /** The printer's permission store refused the last action (KAN-2457): who may do it, not a panel-only printer. */
  refusal: Extract<RefusalKind, { kind: 'permission' }> | null = null

  private takePermissionRefusal (err: unknown): boolean {
    const r = classifyRefusal(err)
    if (r.kind !== 'permission') return false
    this.refusal = r
    return true
  }

  toggleEditing () {
    this.editing = !this.editing
    this.resetForm()
  }

  open: boolean = false

  // local form + pristine copy
  form = {
    ssid: '',
    password: '',
    securityEnabled: true
  }

  private original = { ...this.form }

  /** The known key starts shown, readable (KAN-9222); the eye hides it. */
  passwordVisible = true
  private statusPollId: number | null = null
  private destroyed = false
  private requestedApState: boolean | null = null
  private requestedApStateUntil = 0

  private stopHotspotPoll: (() => void) | null = null

  /** Who is on the hotspot, from the shared poll (KAN-4297). */
  get stations (): HotspotStations | null {
    return hotspotState.stations
  }

  /**
   * The empty line when nobody is on the hotspot. A count is not repeated
   * here (KAN-9222): the rail/tab count shows it, once.
   */
  get deviceLine (): string {
    return this.stations?.count ? '' : 'No devices connected'
  }

  /** The printer sent the list (a printer that predates it sends the count only). */
  get hasClients (): boolean {
    return !!this.stations?.clients?.length
  }

  get autoOffLine (): string | null {
    return autoOffIn(this.stations?.autoOffAt ?? null)
  }

  connectedFor (seconds: number | null): string {
    return connectedFor(seconds)
  }

  dbmLevel (dbm: number | null): number {
    return dbmLevel(dbm)
  }

  async mounted () {
    this.stopHotspotPoll = startHotspotPoll()
    await this.fetchConfig()
    if (!this.destroyed) {
      this.statusPollId = window.setInterval(() => {
        this.refreshStatus()
      }, 1000)
    }
  }

  beforeDestroy () {
    this.destroyed = true
    this.nmcliOwner.drop()
    this.stopHotspotPoll?.()
    this.stopHotspotPoll = null
    if (this.statusPollId !== null) {
      window.clearInterval(this.statusPollId)
      this.statusPollId = null
    }
  }

  /** Over Bluetooth or Muon3D: muon-link's hotspot read gives the name and whether it needs a password; no device status. */
  private async fetchRemoteConfig () {
    const { current } = settingsPrinter(this.$store)
    try {
      const [response, secretAccess] = await Promise.all([
        this.aux(() => this.auxApi.ap.apShowCredentialsWifiApShowGet()),
        readSecretAccess()
      ])
      if (!current() || this.destroyed) return
      this.apCredentials = this.withSecretRule(response.data, secretAccess)
      this.hotspotProblem = null
      this.resetForm()
    } catch (e) {
      if (!current() || this.destroyed || isDropped(e)) return
      console.error('Failed to load hotspot config', e)
      this.hotspotProblem = managedNetworkProblem(e, 'the hotspot')
      if (this.hotspotProblem || this.takePermissionRefusal(e)) return
      EventBus.$emit(`${this.$t('app.wifi.msg.hotspot.load_error')} ${this.errorText(e)}`, { type: 'error', timeout: 5000 })
    }
  }

  /**
   * The password and join code follow the printer's access mode (I-890, D-272):
   * Open shows them to anyone who reaches Control, Protected to the owner and
   * members only. When they are not for this browser the key is dropped here,
   * so no form field, join code or text can show it; the card says where the
   * code is instead.
   */
  private withSecretRule (credentials: APCredentials, access: 'shown' | 'hidden'): APCredentials {
    return access === 'shown' ? credentials : { ...credentials, password: null }
  }

  private async fetchConfig () {
    const { current } = settingsPrinter(this.$store)
    if (this.locked) return
    if (this.remote) return this.fetchRemoteConfig()
    try {
      const [statusResponse, credentialsResponse, secretAccess] = await Promise.all([
        this.aux(() => this.auxApi.ap.wifiStatusWifiApDeviceStatusGet()),
        this.aux(() => this.auxApi.ap.apShowCredentialsWifiApShowGet()),
        readSecretAccess()
      ])
      if (!current() || this.destroyed) return
      this.applyDeviceStatus(statusResponse.data)
      this.apCredentials = this.withSecretRule(credentialsResponse.data, secretAccess)
      this.resetForm()
    } catch (e) {
      if (!current() || this.destroyed || isDropped(e)) return
      console.error('Failed to load hotspot config', e)
      if ((e as any)?.response?.status === 403) {
        // A load nobody asked for, refused by network protection. The card
        // says so once the level arrives; a toast would only repeat it.
        this.$store.dispatch('protection/onRefused')
      } else {
        EventBus.$emit(`${this.$t('app.wifi.msg.hotspot.load_error')} ${this.errorText(e)}`, { type: 'error', timeout: 5000 })
      }
    }
  }

  private async refreshStatus () {
    const { current } = settingsPrinter(this.$store)
    if (this.locked || this.remote) return
    try {
      const response = await this.aux(() => this.auxApi.ap.wifiStatusWifiApDeviceStatusGet())
      if (!current() || this.destroyed) return
      this.applyDeviceStatus(response.data)
    } catch (_) {
      // Dropping the hotspot can briefly drop Fluidd's request transport too.
      // A later poll reconciles when the printer is reachable again.
    }
  }

  private applyDeviceStatus (status: Device) {
    const observedState = status.state === 'connected'
    if (
      this.requestedApState !== null &&
      Date.now() < this.requestedApStateUntil &&
      observedState !== this.requestedApState
    ) return

    this.requestedApState = null
    this.deviceStatus = status
  }

  get isDirty (): boolean {
    return (
      this.form.ssid !== this.original.ssid ||
      this.form.securityEnabled !== this.original.securityEnabled ||
      (this.form.securityEnabled &&
        this.form.password !== this.original.password)
    )
  }

  private resetForm () {
    if (!this.apCredentials) return
    this.form.ssid = this.apCredentials.ssid
    // The key the printer reports is shown, readable (KAN-9222); a redacted
    // one stays blank and a new key can still be typed here.
    this.form.password = this.apCredentials.password ?? ''
    this.passwordVisible = true
    // Older Aux versions do not expose the safe boolean. Keep the secure
    // fallback until the matching OS update reaches the printer.
    this.form.securityEnabled = this.apCredentials.security_enabled ?? true
    this.original = { ...this.form }
  }

  async applyChanges () {
    const { current } = settingsPrinter(this.$store)
    if (!this.apCredentials) return
    this.applying = true
    try {
      const payload: APCredentials = {
        ssid: this.form.ssid,
        password: this.form.securityEnabled
          ? this.form.password
          : null
      }
      const route = routeFor('hotspot-edit', refusedHere)
      // Over a managed route there is no /wifi/ap/modify: muon-link takes /change only.
      if (this.remote || (route.kind === 'call' && route.path === '/wifi/ap/change')) {
        await this.changeAtPrinter()
        if (!current() || this.destroyed) return
        this.applying = false
        this.toggleEditing()
        return
      }
      try {
        await this.aux(() => this.auxApi.ap.apModifyWifiApModifyPost(payload))
        if (!current() || this.destroyed) return
      } catch (e) {
        if (!current() || this.destroyed || isDropped(e)) return
        // A printer with MuonOS #492 lets only its own screen use /wifi/ap/modify.
        // An older one answers it; this runs only on a 403 or 404.
        if (!fallsBack(e)) throw e
        refusedHere.hotspotEdit = true
        await this.changeAtPrinter()
        if (!current() || this.destroyed) return
        this.applying = false
        this.toggleEditing()
        return
      }
      // on success, commit new “original” snapshot
      // this.original = { ...this.form }
      await this.fetchConfig() // re-fetch to get the latest config
      if (!current() || this.destroyed) return
      // Re-activate once so NetworkManager applies the saved profile. This is
      // also the only activation request when the hotspot was previously off.
      await this.changeHotspotState(true)
      if (!current() || this.destroyed) return
    } catch (e) {
      if (!current() || this.destroyed || isDropped(e)) return
      console.error('Failed to apply hotspot config', e)
      if (this.takePermissionRefusal(e)) {
        this.applying = false
        this.toggleEditing()
        return
      }
      if ((e as any)?.response?.status === 403) this.$store.dispatch('protection/onRefused')
      EventBus.$emit(`${this.$t('app.wifi.msg.hotspot.apply_error')} ${this.errorText(e)}`, { type: 'error', timeout: 5000 })
    }
    this.applying = false
    this.toggleEditing() // close the form
  }

  /**
   * POST /wifi/ap/change: the printer's screen asks the person standing there,
   * and the new name or key applies when they confirm. Nothing changes here.
   */
  private async changeAtPrinter () {
    const { current } = settingsPrinter(this.$store)
    const body = hotspotChangeBody(this.form, this.original.ssid, this.original.securityEnabled)
    if (!body) {
      // /wifi/ap/change cannot make a hotspot open.
      EventBus.$emit(panelOnlyMessage('make the hotspot open'), { type: 'error', timeout: 8000 })
      return
    }
    try {
      await this.aux(() => this.auxApi.apChange(body))
      if (!current() || this.destroyed) return
      EventBus.$emit(
        this.remote ? this.$t('app.wifi.hotspot_sent').toString() : 'Press the knob on the printer to confirm. The hotspot changes when you do.',
        { type: 'primary', timeout: 10000 }
      )
    } catch (e) {
      if (!current() || this.destroyed || isDropped(e)) return
      const problem = this.remote ? managedNetworkProblem(e, 'the hotspot') : null
      if (problem) {
        EventBus.$emit(problem.message, { type: 'error', timeout: 8000 })
      } else if (this.takePermissionRefusal(e)) {
        // The store refused this caller; the notice says who may.
      } else if (isPanelOnlyRefusal(e)) {
        EventBus.$emit(panelOnlyMessage('change the hotspot'), { type: 'error', timeout: 8000 })
      } else {
        EventBus.$emit(`${this.$t('app.wifi.msg.hotspot.apply_error')} ${this.errorText(e)}`, { type: 'error', timeout: 5000 })
      }
    }
  }

  undoChanges () {
    this.resetForm()
    this.toggleEditing()
  }

  // —— keep switch ↔ password in sync ——
  @Watch('form.password')
  private onPasswordEdited (newVal: string) {
    // Typing a key turns security on; clearing a typed key does not flip a
    // secured hotspot to open (the current key is redacted, never shown).
    if (newVal) this.form.securityEnabled = true
  }

  @Watch('form.securityEnabled')
  private onSecurityToggled (newVal: boolean) {
    if (!newVal) {
      // switching security off wipes the password
      this.form.password = ''
    } else {
      // switching on → focus the password field
      this.$nextTick(() => {
        const pw = this.$refs.passwordInput as any
        if (pw && pw.focus) pw.focus()
        else if (pw && pw.$el) {
          const inp = pw.$el.querySelector('input')
          inp && inp.focus()
        }
      })
    }
  }

  public get ssidRules (): Array<(v: string) => true | string> {
    return [
      (v: string) => !!v || i18n.t('app.general.simple_form.error.required').toString()
    ]
  }

  /**
   * WPA-PSK rule: either
   *  • exactly 64 hex digits, or
   *  • 8–63 printable-ASCII chars (32–126)
   */
  public get passwordRules (): Array<(v: string) => true | string> {
    return [
      (v: string): true | string => {
        if (!this.form.securityEnabled) return true
        // Over a managed route the key is never shown, so a rename leaves it blank: the printer keeps its key.
        if (this.remote && v === '' && this.original.securityEnabled) return true

        // 1) allow exactly 64 hex digits
        if (/^[0-9A-Fa-f]{64}$/.test(v)) {
          return true
        }

        // 2) enforce length
        if (v.length < 8) {
          return i18n.t('app.wifi.password.too-short').toString()
        }
        if (v.length > 63) {
          return i18n.t('app.wifi.password.too-long').toString()
        }

        // 3) catch any non-printable-ASCII chars
        const invalidChars = Array.from(v)
          .filter(ch => {
            const code = ch.charCodeAt(0)
            return code < 32 || code > 126
          })
          // dedupe same character in the list
          .filter((ch, idx, arr) => arr.indexOf(ch) === idx)
        if (invalidChars.length) {
          return i18n.t('app.wifi.password.invalid-character').toString() + ': ' +
            invalidChars.map(c => {
              const code = c.charCodeAt(0)
              // show either the literal or its hex code if whitespace
              return /\s/.test(c)
                ? `0x${code.toString(16).padStart(2, '0')}`
                : `'${c}'`
            }).join(', ')
        }

        // if we made it here, it's valid ASCII & length
        return true
      }
    ]
  }

  toggling: boolean = false

  readonly panelOnlyNote = PANEL_ONLY_NOTE

  get hotspotOffIsPanelOnly (): boolean {
    return routeFor('hotspot-off', refusedHere).kind === 'panel'
  }

  private async changeHotspotState (wantsOn?: boolean) {
    const { current } = settingsPrinter(this.$store)
    // guard: need credentials and not already toggling
    if (!this.apCredentials || this.toggling) return

    // determine desired state
    const turnOn = wantsOn !== undefined
      ? wantsOn
      : this.deviceStatus?.state !== 'connected'

    this.toggling = true
    this.requestedApState = turnOn
    this.requestedApStateUntil = Date.now() + 5000
    this.apState = turnOn
    try {
      if (turnOn) {
        await this.aux(() => this.auxApi.ap.apUpWifiApUpPost())
      } else {
        await this.aux(() => this.auxApi.ap.apDownWifiApDownPost())
      }
    } catch (e) {
      if (!current() || this.destroyed || isDropped(e)) return
      this.requestedApState = null
      this.apState = this.deviceStatus?.state === 'connected'
      console.error('Hotspot toggle failed', e)
      const problem = this.remote ? managedNetworkProblem(e, 'the hotspot') : null
      if (problem) {
        EventBus.$emit(problem.message, { type: 'error', timeout: 8000 })
        return
      }
      if (this.takePermissionRefusal(e)) return
      if (!turnOn && isPanelOnlyRefusal(e)) {
        // Turning the hotspot off has no open route: it is the printer's screen now.
        refusedHere.hotspotOff = true
        EventBus.$emit(panelOnlyMessage('turn the hotspot off'), { type: 'error', timeout: 8000 })
        return
      }
      if (turnOn && isPanelOnlyRefusal(e)) {
        // An owner can turn AUX_NETWORK_STRICT on, and then /wifi/ap/up is refused too.
        EventBus.$emit(panelOnlyMessage('turn the hotspot on'), { type: 'error', timeout: 8000 })
        return
      }
      if ((e as any)?.response?.status === 403) this.$store.dispatch('protection/onRefused')
      EventBus.$emit(`${this.$t('app.wifi.msg.hotspot.toggle_error')} ${this.errorText(e)}`, { type: 'error', timeout: 5000 })
    } finally {
      if (current()) this.toggling = false
    }
  }

  // ------------------------------------------------------
  // NEW: local switch state for the v-switch
  apState: boolean = false

  // Sync switch → deviceStatus whenever we re-fetch
  @Watch('deviceStatus', { immediate: true })
  private onDeviceStatusChanged (newStatus: Device | null) {
    this.apState = newStatus?.state === 'connected'
  }
  // ------------------------------------------------------

  /** The hotspot's key, when the printer reports one (KAN-9222). */
  get hotspotPassword (): string {
    return this.apCredentials?.password ?? ''
  }

  // A join code: open hotspots join with no key; a secured one joins with its
  // key, when the printer reports it. When it does not, no code is drawn and
  // the text below says where the code is instead.
  get QrValue (): string {
    if (!this.apCredentials) return ''
    return hotspotQrValue(this.apCredentials.ssid, this.apCredentials.password, this.apCredentials.security_enabled)
  }

  // Where to get the code instead, when this page draws none.
  get printerName (): string {
    return this.$store.getters['config/getDisplayName'] ?? ''
  }

  delayedEditing: boolean = this.editing
  @Watch('editing')
  onEditingChanged (newVal: boolean) {
    const { current } = settingsPrinter(this.$store)
    window.setTimeout(() => {
      if (current() && !this.destroyed) this.delayedEditing = newVal
    }, 100)
  }

    @Watch('deviceStatus', { immediate: true })
  emitDeviceStatus (v: Device|null) {
    this.$emit('update:device-status', v)
  }

  @Watch('toggling', { immediate: true })
    emitToggling (v: boolean) {
      this.$emit('update:toggling', v)
    }
}
</script>

<style lang="scss" scoped>
  .hs {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    padding: 20px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .hs--page {
    padding: 18px;
    gap: 14px;
  }

  .hs__head {
    .hs__titles h2 {
      display: flex;
      align-items: center;
      gap: 10px;
    }
  }

  .hs__ico {
    color: var(--m3d-text-muted);
  }

  .hs--compact {
    gap: 6px;
    padding: 4px 0;
    border-radius: 0;
    background: transparent;

    .hs__titles h2 {
      font-size: 14px;
    }
  }

  .hs__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .hs__titles {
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

  .hs__note {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .hs__people {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .hs__autooff {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;

    b {
      color: var(--m3d-text);
      font-weight: 600;
    }

    .frame-icon {
      color: var(--m3d-warning);
    }
  }

  .hs__empty {
    margin: 0;
    padding: 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    font-size: 14px;
    font-weight: 500;
  }

  .hs__list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs__client {
    display: grid;
    grid-template-columns: 36px minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1.3fr) 118px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-height: 56px;
    padding: 8px 0;
    font-size: 14px;

    & + & {
      border-top: 1px solid var(--m3d-border);
    }
  }

  .hs__client--head {
    min-height: 24px;
    padding: 0;
    color: var(--m3d-text-subtle);
    font-size: 11px;
    letter-spacing: 0.06em;
    text-transform: uppercase;

    & + & {
      border-top: 0;
    }

    & + .hs__client {
      border-top: 0;
    }
  }

  .hs__dev-ico {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
  }

  .hs__name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    min-width: 0;

    b {
      overflow-wrap: anywhere;
      font-size: 15px;
      font-weight: 600;
    }
  }

  .hs__unnamed {
    color: var(--m3d-text-muted);
    font-weight: 500 !important;
  }

  .hs__you {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--m3d-accent-soft);
    color: var(--m3d-accent);
    font-size: 11px;
    font-weight: 600;
  }

  .hs__cell {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .hs__mono {
    font-family: var(--m3d-font-mono);
    font-size: 12px;
  }

  .hs__sig {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
  }

  .hs__bars {
    flex: none;
    width: 20px;
    height: 16px;

    rect {
      fill: var(--m3d-border-strong);
    }

    .hs__bar--on {
      fill: var(--m3d-text);
    }
  }

  // On a phone a device is a card of three short lines, not a table.
  @media (max-width: 760px) {
    .hs__client--head {
      display: none;
    }

    .hs__client {
      grid-template-columns: 36px 1fr auto;
      grid-template-areas:
        'ico name name'
        '. ip mac'
        '. conn sig';
      gap: 4px 12px;
      padding: 12px 0;
    }

    .hs__dev-ico { grid-area: ico; align-self: start; }
    .hs__name { grid-area: name; }
    .hs__ip { grid-area: ip; }
    .hs__mac { grid-area: mac; text-align: right; }
    .hs__conn { grid-area: conn; }
    .hs__sig { grid-area: sig; justify-self: end; }
  }

  .hs__body {
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
  }

  .hs__form {
    display: flex;
    flex: 1 1 280px;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .hs__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 14px;
  }

  .hs__buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .hs__pair {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .hs__buttons--end {
    justify-content: flex-end;
  }

  .hs__join {
    display: flex;
    flex: 0 1 180px;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 14px;
    border-radius: 16px;
    background: var(--m3d-surface-2);
    text-align: center;

    p {
      margin: 0;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .hs__qr {
    padding: 8px;
    border-radius: 10px;
    background: #fff;
    line-height: 0;
  }

  .hs__dialog {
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
</style>
