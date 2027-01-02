<template>
  <bluetooth-sheet
    :value="open"
    :step="step"
    :persistent="phase === 'connecting' || phase === 'setup'"
    label="Set up over Bluetooth"
    close-tid="ble-setup-close"
    @close="open = false"
  >
    <!--
      No button in a first set-up. A printer that is set up already is none: the stop is drawn for it, while this window
      has a way to it. The stop key is this window's while it is open, but not over a printer's own page (stop-key.ts).
    -->
    <setup-stop
      over-page
      :button="setUpAlready && stopConnected"
      :client="stopClient"
      :lan="lan"
      :printer-id="differed ? '' : printer.endpointId || ''"
      :active="open"
      :name="shortName"
    />
    <p
      v-if="setUpAlready && !stopConnected"
      class="muon-ble-setup__body"
      data-tid="ble-stop-by-hand"
    >
      {{ $t('app.muon.setup.moving.hand') }}
    </p>
    <setup-moving
      v-if="moving"
      :can-open="answers && !!listPage"
      :key-open="answers && !!stopClient && !overPrinterPage"
      key-too
      @open="openPrinterPage"
    />
    <!-- setup-ble-connecting -->
    <div
      v-if="phase === 'connecting'"
      data-tid="setup-ble-connecting"
    >
      <setup-step-card
        flat
        :title="settle.pending ? $t('app.muon.setup.connecting.preparing').toString() : 'Find your printer'"
        sub="Turn the printer on and keep it within a few metres of this device."
      >
        <bluetooth-printer-row
          :name="printerName"
          line="New, not set up"
          :busy="settle.pending ? $t('app.muon.setup.connecting.preparing').toString() : 'Connecting…'"
        />
        <p class="muon-ble-setup__body muon-ble-setup__after">
          {{ slow ? $t('app.muon.setup.compare.connecting_slow') : `This computer stays on its own network and talks to ${shortName} over Bluetooth.` }}
        </p>
        <template #footer>
          <app-btn
            text
            class="setup-step__back"
            data-tid="ble-use-other"
            @click="useOtherWay"
          >
            Use the network or a code instead
          </app-btn>
        </template>
      </setup-step-card>
    </div>

    <!-- The printer has not let this page set it up yet. -->
    <setup-gate-card
      v-else-if="phase === 'gate' && gate"
      flat
      :gate="gate"
      :name="shortName"
      :busy="asking"
      data-tid="setup-ble-gate"
      @again="compare"
    >
      <template #footer>
        <v-btn
          text
          data-tid="ble-gate-wifi"
          @click="useOtherWay"
        >
          Use its Wi-Fi instead
        </v-btn>
      </template>
    </setup-gate-card>

    <!-- setup-ble-compare: the person looks at the printer's screen, and says what is there -->
    <div
      v-else-if="phase === 'compare'"
      data-tid="setup-ble-compare"
    >
      <setup-step-card
        v-if="!code"
        flat
        :title="$t('app.muon.setup.compare.title').toString()"
      >
        <p
          class="muon-ble-setup__body"
          role="status"
          data-tid="ble-sas-getting"
        >
          <v-progress-circular
            indeterminate
            size="14"
            width="2"
          />
          {{ $t('app.muon.setup.compare.getting', { name: shortName }) }}
        </p>
      </setup-step-card>
      <setup-step-card
        v-else
        flat
        :title="$t('app.muon.setup.compare.title').toString()"
        :sub="$t(code.length === 6 ? 'app.muon.setup.compare.waiting_six' : 'app.muon.setup.compare.waiting', { name: shortName }).toString()"
      >
        <setup-screen-picture
          code
          :lines="shownCode.split(' ')"
          :label="$t('app.muon.setup.compare.picture', { code: shownCode }).toString()"
        />
        <p
          class="muon-ble-setup__question"
          data-tid="ble-sas"
          role="img"
          :aria-label="code.split('').join(' ')"
        >
          {{ $t('app.muon.setup.compare.ask', { code: shownCode }) }}
        </p>
        <p class="muon-ble-setup__body">
          {{ slow ? $t('app.muon.setup.compare.late') : $t('app.muon.setup.compare.why') }}
        </p>
        <template #footer>
          <v-btn
            text
            class="setup-step__back"
            data-tid="ble-sas-dark"
            @click="useOtherWay"
          >
            {{ $t('app.muon.setup.compare.dark') }}
          </v-btn>
          <v-btn
            text
            data-tid="ble-sas-mismatch"
            @click="theyDiffer"
          >
            {{ $t('app.muon.setup.compare.no') }}
          </v-btn>
          <app-btn
            color="primary"
            data-tid="ble-sas-match"
            @click="theyMatch"
          >
            {{ $t('app.muon.setup.compare.yes') }}
          </app-btn>
        </template>
      </setup-step-card>
    </div>

    <!-- No characters: this way ends here, and the printer's own Wi-Fi is the way on. -->
    <div
      v-else-if="phase === 'no-code'"
      data-tid="setup-ble-no-code"
    >
      <setup-step-card
        flat
        :title="$t(`app.muon.setup.compare.${noCode}_title`, { name: shortName }).toString()"
      >
        <p class="muon-ble-setup__body">
          {{ $t(`app.muon.setup.compare.${noCode}_body`) }}
        </p>
        <template #footer>
          <v-btn
            v-if="canRetry"
            text
            data-tid="ble-code-again"
            @click="connect"
          >
            {{ $t('app.muon.setup.gate.again') }}
          </v-btn>
          <app-btn
            color="primary"
            data-tid="ble-code-wifi"
            @click="useOtherWay"
          >
            Use its Wi-Fi instead
          </app-btn>
        </template>
      </setup-step-card>
    </div>

    <!-- setup-ble-mismatch -->
    <div
      v-else-if="phase === 'mismatch'"
      data-tid="setup-ble-mismatch"
    >
      <setup-step-card
        flat
        title="That wasn't your printer"
        sub="The codes were different, so this page hung up and sent nothing."
      >
        <p class="muon-ble-setup__body">
          Set {{ shortName }} up through its own Wi-Fi instead, where what answers over Bluetooth
          doesn't matter.
        </p>
        <template #footer>
          <v-btn
            text
            @click="connect"
          >
            Try Bluetooth again
          </v-btn>
          <app-btn
            color="primary"
            @click="useOtherWay"
          >
            Use its Wi-Fi instead
          </app-btn>
        </template>
      </setup-step-card>
    </div>

    <!-- setup-ble-failed, and the other reasons a session did not start -->
    <div
      v-else-if="phase === 'failed'"
      data-tid="setup-ble-failed"
    >
      <setup-step-card
        flat
        :title="failure === 'set-up' ? `${shortName} is set up already` : failure === 'unsupported'
          ? `This page can't set printers up over Bluetooth yet` : failure === 'busy' ? `${shortName} is connected to another device`
            : failure === 'dropped' ? `The Bluetooth connection to ${shortName} dropped` : failure === 'not-ready' ? `${shortName} isn't ready yet` : `Couldn't reach ${shortName}`"
      >
        <p class="muon-ble-setup__body">
          <template v-if="failure === 'set-up'">
            {{ shortName }} only takes a new connection over Bluetooth before it is set up. Join the
            network it's on, or link it to your account at the printer.
          </template>
          <template v-else-if="failure === 'unsupported'">
            The Muon3D console hasn't been updated for Bluetooth yet. Use {{ shortName }}'s Wi-Fi
            instead.
          </template>
          <template v-else-if="failure === 'busy'">
            Only one device at a time can use {{ shortName }}'s Bluetooth. Disconnect the other one, then
            try again, or use {{ shortName }}'s Wi-Fi instead.
          </template>
          <template v-else-if="failure === 'dropped'">
            Another device may be connected to {{ shortName }}: only one at a time can use its Bluetooth.
            Check that, then try again, or use {{ shortName }}'s Wi-Fi instead.
          </template>
          <template v-else-if="failure === 'not-ready'">
            {{ shortName }} is near, but it isn't answering yet. It may still be starting. Wait a minute,
            then try again.
          </template>
          <template v-else>
            {{ shortName }} stopped answering over Bluetooth. Bring this computer closer, or use
            {{ shortName }}'s Wi-Fi instead.
          </template>
        </p>
        <template
          v-if="failure === 'set-up' && printer.endpointId"
          #footer
        >
          <!-- Set up already: not for setup, but this browser can pair with it over Bluetooth, signed in or not. -->
          <app-btn
            color="primary"
            data-tid="ble-pair-instead"
            @click="pairInstead"
          >
            Pair over Bluetooth
          </app-btn>
        </template>
        <template
          v-else-if="failure !== 'set-up'"
          #footer
        >
          <v-btn
            :text="failure !== 'unsupported'"
            :color="failure === 'unsupported' ? 'primary' : undefined"
            data-tid="ble-use-wifi"
            @click="phase = 'hotspot'"
          >
            Use its Wi-Fi instead
          </v-btn>
          <app-btn
            v-if="failure !== 'unsupported'"
            color="primary"
            data-tid="ble-retry"
            @click="connect"
          >
            Try again
          </app-btn>
        </template>
      </setup-step-card>
    </div>

    <!-- The hotspot route: it does not depend on what answers over Bluetooth. -->
    <div
      v-else-if="phase === 'hotspot'"
      data-tid="setup-ble-hotspot"
    >
      <setup-own-wifi
        flat
        :name="shortName"
        :hint="printer.localName"
        :characters-only="!link.compared"
      />
    </div>

    <!-- After "They match": the steps, over the same connection. -->
    <div
      v-else-if="phase === 'setup' && client"
      data-tid="setup-ble-steps"
    >
      <setup-wifi-steps
        :client="client"
        over-bluetooth
        @installing="installing = true"
        @pressed="finish"
      >
        <template #done>
          <p class="muon-ble-setup__body">
            {{ shortName }} is on its Wi-Fi. Search again to open it from this page.
          </p>
          <app-btn
            color="primary"
            @click="finish"
          >
            Back to the list
          </app-btn>
        </template>
        <template #elsewhere>
          <app-btn
            text
            @click="finish"
          >
            Back to the list
          </app-btn>
        </template>
      </setup-wifi-steps>
    </div>

    <!-- The connection ended before setup finished. -->
    <div
      v-else-if="phase === 'lost'"
      data-tid="setup-ble-lost"
    >
      <setup-step-card
        flat
        :title="updateRestart ? `${shortName} is restarting to finish its update` : `The Bluetooth connection to ${shortName} dropped`"
      >
        <p class="muon-ble-setup__body">
          <template v-if="updateRestart">
            The Bluetooth link ends while it restarts. Carry on at its screen, or search again in a
            few minutes to find it.
          </template>
          <template v-else-if="joinedWifi">
            {{ shortName }} is on {{ joinedWifi }}. Search again to find it there, or carry on at its
            screen.
          </template>
          <template v-else>
            Bring this computer closer and try again, or use {{ shortName }}'s Wi-Fi instead.
          </template>
        </p>
        <template #footer>
          <v-btn
            text
            @click="finish"
          >
            Back to the list
          </v-btn>
          <app-btn
            v-if="!joinedWifi && !updateRestart"
            color="primary"
            @click="connect"
          >
            Try again
          </app-btn>
        </template>
      </setup-step-card>
    </div>
  </bluetooth-sheet>
</template>

<script lang="ts">
import { Component, Prop, VModel, Vue, Watch } from 'vue-property-decorator'
import SetupStepCard from '@/components/muon-setup/SetupStepCard.vue'
import BluetoothSheet from './BluetoothSheet.vue'
import BluetoothPrinterRow from './BluetoothPrinterRow.vue'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import SetupGateCard from '@/components/muon-setup/SetupGateCard.vue'
import SetupOwnWifi from '@/components/muon-setup/SetupOwnWifi.vue'
import SetupScreenPicture from '@/components/muon-setup/SetupScreenPicture.vue'
import SetupMoving from '@/components/muon-setup/SetupMoving.vue'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import { sameSuffix, suffixOf } from '@/services/muon-setup/route'
import { isPrinterPage } from '@/services/muon-setup/stop-key'
import { statedSuffix } from '@/services/muon-setup/waiting'
import { SetupVisit, mayBeMoving, normalPageFor, type SetupVisitIs } from '@/services/muon-setup/arrival'
import { leaveSetup } from '@/services/muon-setup/page-from-setup'
import { connectForSetup, type BleSetupFailure, type BleSetupSession } from '@/services/muon-ble/setup'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { afterSetupRefusal } from '@/services/muon-ble/setupOffer'
import { createSetupClient, type SetupClient } from '@/services/muon-setup/client'
import { groupedCharacters } from '@/services/muon-setup/compare'
import { applyState, resetSetupState, setLocal, setupState, type SetupGate } from '@/services/muon-setup/state'
import { PENDING_TIMEOUT_MS, SETTLE_INTERVAL_MS, SETTLE_TIMEOUT_MS, type SetupState } from '@/services/muon-setup/types'

type Phase = 'connecting' | 'gate' | 'compare' | 'no-code' | 'mismatch' | 'failed' | 'hotspot' | 'setup' | 'lost'

/** The radio's own limits are shorter (link.ts); this one is for what comes after it, which has none. */
const CONNECT_LIMIT_MS = 75000
/** A wait this long gets a line on what to expect, or on what else to do. */
const SLOW_AFTER_MS = 15000

/**
 * Setup over Bluetooth from the hosted page (ADR 0032 D7; WS-16 batch 8's
 * `setup-ble-*` screens, in Fluidd's dialog). The computer stays on its own
 * network. Until the person has said that the characters are the same on the
 * printer's screen, the printer hears only that this page is there: reads, its
 * claim and the comparison itself. Nothing of the person, and no step.
 *
 * Laid out as the Bluetooth sheet (v3 `bluetooth` storyboard): step 1 finds
 * the printer and checks the code, step 2 is setup's own steps over the same
 * connection, step 3 is the printer set up.
 */
@Component({ components: { BluetoothSheet, BluetoothPrinterRow, SetupGateCard, SetupMoving, SetupOwnWifi, SetupScreenPicture, SetupStepCard, SetupStop, SetupWifiSteps } })
export default class BluetoothSetupDialog extends Vue {
  @VModel({ type: Boolean })
    open!: boolean

  @Prop({ type: Object, required: true })
  readonly printer!: NearbyPrinter

  @Prop({ type: Boolean })
  readonly connectRequested!: boolean

  /** For tests: what `connectForSetup` is. */
  @Prop({ type: Function, default: connectForSetup })
  readonly connector!: typeof connectForSetup

  /** This printer's way on this network, where the page has proven one: the stop goes there too. */
  @Prop({ type: Object, default: null })
  readonly lan!: SetupClient | null

  /** The full id of the printer that was chosen, where one was: no other is set up here. */
  @Prop({ type: String, default: '' })
  readonly wanted!: string

  private isAnother (printerId: string): boolean {
    return !!this.wanted && printerId.toLowerCase() !== this.wanted.toLowerCase()
  }

  phase: Phase = 'connecting'
  /** An update was started over this link: the printer restarts and the link ends. */
  installing = false
  updateRestart = false
  failure: BleSetupFailure | null = null
  code = ''
  /** The printer has characters, they only did not come: the same way may be tried again. */
  canRetry = false
  /** The claim is on its way. */
  asking = false
  /** This wait has gone on for a while. */
  slow = false
  private slowTimer: ReturnType<typeof setTimeout> | null = null
  private limitTimer: ReturnType<typeof setTimeout> | null = null
  client: SetupClient | null = null

  private visit = new SetupVisit()
  visitIs: SetupVisitIs = 'open'

  /**
   * The state held, where it is this printer's: every set-up of this tab shares it, and so does the printer Control has open.
   * One that gives no name counts once this window has read the printer itself.
   */
  get itsState (): SetupState | null {
    const stated = statedSuffix(setupState.state)
    const its = suffixOf(this.printer.localName) || suffixOf(this.printer.display)
    return (stated && its ? sameSuffix(stated, its) : this.reached) ? setupState.state : null
  }

  /** What of the printer's state the visit is judged by. */
  get visitFacts (): string {
    const state = this.itsState
    return `${state?.state} ${state?.needs_press} ${state?.driver?.client_id} ${setupState.local.changingWifi}`
  }

  @Watch('visitFacts')
  onVisitFacts () {
    this.visitIs = this.visit.see(this.itsState, setupState.local)
  }

  get setUpAlready (): boolean {
    return (this.phase === 'failed' && this.failure === 'set-up') || (this.phase === 'setup' && this.visitIs === 'set-up-already')
  }

  /** A connection to the printer is there now: this window's, or the page's on this network. */
  get stopConnected (): boolean {
    return !!this.lan || (this.phase === 'setup' && !!this.session)
  }

  /** Of the printer this window reached: nothing is carried over from one looked at before. */
  get moving (): boolean {
    if (this.setUpAlready || this.phase === 'mismatch' || !this.reached) return false
    return mayBeMoving(this.itsState)
  }

  /** The printer is heard over this window's connection just now. */
  get answers (): boolean {
    return ['compare', 'gate', 'no-code', 'setup'].includes(this.phase) && !!this.session && !setupState.unreachable
  }

  /** A printer's own page lies under this window: the stop key is that printer's, and is not named here. */
  get overPrinterPage (): boolean {
    return isPrinterPage(this.$route)
  }

  /** This window has read this printer's state. */
  reached = false

  /** The printer's normal page, where this browser already knows a way to it. Null over Bluetooth alone. */
  get listPage (): string | null {
    const name = this.printer.localName || this.printer.display
    return normalPageFor({ id: this.printer.endpointId ?? '', suffix: suffixOf(name), apiUrl: '' })
  }

  openPrinterPage () {
    const page = this.listPage
    if (!page) return
    this.open = false
    leaveSetup(page, this.$router).catch(() => undefined)
  }

  /** What the stop is told: the last connection that was open. */
  stopClient: SetupClient | null = null
  /** The characters were not the same: that device and its id are gone for good. */
  differed = false
  /** This connection's: whether the person has compared its characters. */
  private link = { compared: false }
  private session: BleSetupSession | null = null
  /** Bumped by every attempt, so a late answer from an earlier one is dropped. */
  private attempt = 0
  /**
   * The undecided stretch's clock (KAN-1504), kept across redials so the cap counts from the
   * first undecided answer. Shared with `connectForSetup`, which fills it in while it waits.
   */
  settle: { from: number | null, pending: boolean } = { from: null, pending: false }
  private redialTimer: ReturnType<typeof setTimeout> | null = null
  /** Cancels a connect that is still waiting for the printer to decide. */
  private abort: AbortController | null = null

  get printerName (): string {
    return this.itsState?.printer?.display || this.printer.display || this.printer.localName || 'Printer'
  }

  /** "Walnut", as the screens say it. */
  get shortName (): string {
    return this.itsState?.printer?.name || this.printerName.split(' · ')[0]
  }

  get shownCode (): string {
    return groupedCharacters(this.code)
  }

  /** Why there are no characters: they did not come, or this printer has none here. */
  get noCode (): 'failed' | 'cannot' {
    return this.canRetry ? 'failed' : 'cannot'
  }

  get gate (): SetupGate | null {
    return setupState.gate
  }

  get step (): number {
    if (this.phase === 'setup') return setupState.state?.state === 'complete' ? 3 : 2
    return this.phase === 'lost' ? 2 : 1
  }

  get joinedWifi (): string | null {
    const network = setupState.state?.steps.network
    return network && network.addresses.length ? network.ssid ?? 'its network' : null
  }

  created () {
    this.connect()
  }

  destroyed () {
    this.hangUp()
  }

  /** The start of a wait, or its end. */
  private waits (on: boolean) {
    if (this.slowTimer !== null) clearTimeout(this.slowTimer)
    this.slowTimer = on ? setTimeout(() => { this.slow = true }, SLOW_AFTER_MS) : null
    this.slow = false
  }

  /** The printer has answered, or this page has given up on it. */
  private connected () {
    if (this.limitTimer !== null) clearTimeout(this.limitTimer)
    this.limitTimer = null
  }

  /** The yes at the printer came, or the other device let go: on with the characters. */
  @Watch('gate')
  onGate (gate: SetupGate | null) {
    if (!gate && this.phase === 'gate' && !this.asking) this.compare()
  }

  get printerCode () { return setupState.state?.nearby?.code } @Watch('printerCode') onPrinterCode (now?: string) { if (!now && this.phase === 'compare' && this.code.length === 8 && !this.asking) this.compare() }

  @Watch('open')
  async onOpen (value: boolean) {
    if (value) return
    // Closed before anything was set: the printer is as new as it was, and free for the next device.
    if (setupState.state?.state === 'new') await this.client?.release()
    await this.hangUp()
  }

  /** `redial` carries the undecided clock on; a person's own try starts it again. */
  async connect (redial: boolean | Event = false) {
    if (redial !== true) this.settle = { from: null, pending: false }
    await this.hangUp()
    const attempt = ++this.attempt
    this.installing = false
    this.updateRestart = false
    this.phase = 'connecting'
    this.failure = null
    this.waits(true)
    const expected = this.printer.endpointId
    const abort = new AbortController()
    this.abort = abort
    const link = this.link = { compared: false }
    // A printer that says it is still preparing is waited for longer (`settle`); one that says nothing at all is not.
    const limit = () => {
      if (attempt !== this.attempt) return
      if (this.settle.pending || this.settle.from !== null) { this.limitTimer = setTimeout(limit, CONNECT_LIMIT_MS); return }
      this.hangUp()
      this.failure = 'not-ready'
      this.phase = 'failed'
    }
    this.limitTimer = setTimeout(limit, CONNECT_LIMIT_MS)
    const result = await this.connector(this.printer, {
      signal: abort.signal,
      settle: this.settle,
      // The stop has this connection from the moment it is open, also while the printer is still preparing.
      onTransport: (transport, printerId, hangUp) => {
        if (attempt === this.attempt && !this.isAnother(printerId)) this.stopClient = createSetupClient({ transport, printerId, overBluetooth: true, compared: () => link.compared, hangUp })
      }
    })
    if (attempt !== this.attempt) {
      if (result.ok) result.session.close()
      return
    }
    this.connected()
    if (!result.ok) {
      // The stop's connection goes with the one that failed: nothing is called sent over it.
      this.stopClient?.stop()
      // A late advertisement can arrive during the setup probe. Preserve the
      // chooser's Connect intent only while the selected identity still matches.
      const samePrinter = expected && expected === this.printer.endpointId
      if (samePrinter && result.reason === 'set-up' &&
        (this.connectRequested || afterSetupRefusal(this.printer, result.reason) === 'pair')) return this.pairInstead()
      this.failure = result.reason
      this.phase = 'failed'
      return
    }
    const session = result.session
    // Nothing is read from it, claimed or sent: not even a stop.
    if (this.isAnother(session.printerId)) {
      session.close()
      this.open = false
      this.$emit('another')
      return
    }
    this.session = session
    this.code = ''
    resetSetupState()
    setLocal({ droveSetup: false, changingWifi: false, joinRev: null })
    this.visit = new SetupVisit()
    applyState(session.state, { fromGet: true })
    this.reached = true
    if (setupState.undecidedSince === null) {
      this.settle = { from: null, pending: false }
    } else {
      // Kept from the first undecided answer: a redial never restarts the cap.
      this.settle.from ??= Date.now()
      if (setupState.pendingSince !== null) this.settle.pending = true
    }
    const client = createSetupClient({ transport: session.transport, printerId: session.printerId, overBluetooth: true, compared: () => link.compared, hangUp: () => { session.close().catch(() => {}) } })
    this.client = client
    this.stopClient = client
    // Reads only, every 2 s: they carry the code to the printer's screen.
    client.start()
    session.closed.then(() => this.onDropped(attempt))
    if (session.state.capabilities?.compare_required) return this.compare()
    // A printer from before that shows the six characters of the connection itself.
    this.waits(true)
    this.code = session.code
    this.phase = 'compare'
  }

  /** Claims the set-up, which the printer wants first, and gets the characters its screen then shows. */
  async compare () {
    const { client, session, attempt } = this
    if (!client || !session || this.asking) return
    this.asking = true
    this.code = ''
    if (this.phase !== 'gate') this.phase = 'compare'
    this.waits(true)
    try {
      const claimed = await client.claimDriver().catch(() => null)
      if (attempt !== this.attempt) return
      if (!claimed?.ok) {
        this.canRetry = true
        this.phase = setupState.gate ? 'gate' : 'no-code'
        return
      }
      this.phase = 'compare'
      const compared = await client.compare({ printer: session.printerId, page: session.pageId })
      if (attempt !== this.attempt) return
      if (compared.ok) {
        this.code = compared.code
        this.waits(true)
      } else if (compared.reason === 'changed') {
        await this.theyDiffer()
      } else {
        this.canRetry = compared.reason !== 'unavailable'
        this.phase = setupState.gate ? 'gate' : 'no-code'
      }
    } finally {
      if (attempt === this.attempt) this.asking = false
    }
  }

  /**
   * The printer's own Wi-Fi, which needs nothing from its screen. This page lets go of the set-up first: nothing was set, so
   * whichever device goes on there is not asked about.
   */
  async useOtherWay () {
    const client = this.client
    this.phase = 'hotspot'
    await client?.release()
    await this.hangUp()
  }

  theyMatch () {
    this.link.compared = true
    this.client?.keepToken()
    this.client?.post('driver/live', { live: { step: setupState.state?.cursor } }, { rev: false }).catch(() => null)
    this.waits(false)
    this.phase = 'setup'
  }

  async theyDiffer () {
    // Forgotten at once: nothing goes to that device any more, not even a stop.
    this.differed = true
    this.client?.forgetToken()
    this.stopClient?.stop()
    this.stopClient = null
    this.client?.stop()
    this.client = null
    this.$emit('differed', this.printer)
    await this.hangUp()
    this.phase = 'mismatch'
  }

  /** muon-link hangs a setup session up when setup completes, or the radio went. */
  onDropped (attempt: number) {
    if (attempt !== this.attempt || !this.session) return
    this.client?.stop()
    this.session = null
    if (!['gate', 'compare', 'setup'].includes(this.phase)) return
    // An install restarts the printer, so its link going is expected, not a fault.
    this.updateRestart = this.installing || setupState.state?.op?.kind === 'update_install'
    if (setupState.state?.state === 'complete') {
      this.phase = 'setup'
      return
    }
    // `pending` or `unknown` is not "lost": the printer has not decided yet.
    // Dial again every SETTLE_INTERVAL_MS, and after 30 s (12 min for pending) take the
    // ordinary "couldn't reach" path.
    if (setupState.undecidedSince !== null) {
      this.settle.from ??= Date.now()
      if (setupState.pendingSince !== null) this.settle.pending = true
      const cap = this.settle.pending ? PENDING_TIMEOUT_MS : SETTLE_TIMEOUT_MS
      if (Date.now() - this.settle.from < cap) {
        this.redialTimer = setTimeout(() => { this.redialTimer = null; this.connect(true) }, SETTLE_INTERVAL_MS)
        return
      }
      this.failure = 'not-ready'
      this.phase = 'failed'
      return
    }
    this.phase = 'lost'
  }

  async hangUp () {
    this.attempt++
    this.asking = false
    this.connected()
    this.waits(false)
    this.abort?.abort()
    this.abort = null
    if (this.redialTimer !== null) clearTimeout(this.redialTimer)
    this.redialTimer = null
    this.client?.stop()
    this.stopClient?.stop()
    const session = this.session
    this.session = null
    await session?.close().catch(() => {})
  }

  finish () {
    this.open = false
    this.$emit('finished')
  }

  /** Hangs up this setup attempt, then hands the printer to the pairing way in. */
  async pairInstead () {
    await this.hangUp()
    this.open = false
    this.$emit('pair', this.printer)
  }
}
</script>

<style lang="scss" scoped>
.muon-ble-setup {
  &__body {
    font-size: var(--m3d-text-sm);
    color: var(--m3d-text-muted);
    margin: 0 0 12px;
  }

  &__after {
    margin: 12px 0 0;
  }

  &__question {
    margin: 0 0 12px;
    color: var(--m3d-text);
    font-size: 20px;
    font-weight: var(--m3d-weight-semibold);
    text-align: center;
  }
}
</style>
