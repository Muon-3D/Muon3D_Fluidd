<template>
  <div
    class="printer-opening"
    data-tid="printer-opening"
  >
    <!-- The person's press on "Connect over Bluetooth", from the choice to the open printer: it stands above every other word. -->
    <template v-if="overBluetooth">
      <v-progress-circular
        indeterminate
        size="40"
        width="3"
        color="primary"
        class="mb-4"
      />
      <h2 class="printer-opening__title">
        Opening {{ short }} over Bluetooth…
      </h2>
      <p
        class="printer-opening__text"
        role="status"
        data-tid="printer-opening-bluetooth"
      >
        {{ checking ? checkingText : bluetoothLine }}
      </p>
    </template>

    <template v-else-if="unreadable">
      <h2 class="printer-opening__title">
        Couldn't read this browser's saved printers
      </h2>
      <p class="printer-opening__text">
        {{ slug }} may be one of them. Your browser's storage did not answer.
      </p>
      <v-btn
        color="primary"
        data-tid="printer-opening-read-again"
        @click="readAgain"
      >
        Try again
      </v-btn>
    </template>

    <template v-else-if="looking">
      <v-progress-circular
        indeterminate
        size="40"
        width="3"
        color="primary"
        class="mb-4"
      />
      <h2 class="printer-opening__title">
        Looking for {{ slug }} on this network
      </h2>
    </template>

    <template v-else-if="choices">
      <h2 class="printer-opening__title">
        More than one printer here is called {{ slug }}
      </h2>
      <p class="printer-opening__text">
        Choose the one you want.
      </p>
      <div class="printer-opening__actions">
        <v-btn
          v-for="c in choices.rows"
          :key="c.printerId"
          :disabled="c.locked"
          data-tid="printer-opening-choice"
          @click="choose(c.printerId)"
        >
          {{ c.locked ? `${c.label} (locked)` : c.label }}
        </v-btn>
        <v-btn
          text
          to="/"
        >
          All printers
        </v-btn>
      </div>
    </template>

    <template v-else-if="missing">
      <v-icon
        x-large
        class="mb-4 printer-opening__icon"
      >
        $printer3d
      </v-icon>
      <h2 class="printer-opening__title">
        No printer called {{ slug }} here
      </h2>
      <p class="printer-opening__text">
        This browser doesn't know that printer. It may be on another network,
        saved in another browser, or linked to another account.
      </p>
      <div class="printer-opening__actions">
        <bluetooth-way
          v-if="wanted"
          :want="wanted"
          @done="onBluetooth"
        />
        <v-btn
          text
          to="/"
          data-tid="printer-opening-all"
        >
          All printers
        </v-btn>
      </div>
    </template>

    <template v-else-if="refusal">
      <printer-access-request :printer-id="refusal.printerId" />
      <v-btn
        text
        to="/"
      >
        All printers
      </v-btn>
    </template>

    <!-- No secure way in (KAN-13413). In the page, never over it: the emergency stop in the bar stays as it is. -->
    <template v-else-if="plain && !noNetwork">
      <v-icon
        x-large
        class="mb-4 printer-opening__icon"
      >
        $alertCircle
      </v-icon>
      <h2
        class="printer-opening__title printer-opening__title--long"
        data-tid="printer-opening-insecure"
      >
        {{ insecureTitle }}
      </h2>
      <p
        v-if="plain.said && !elsewhere"
        class="printer-opening__text"
        role="status"
        data-tid="printer-opening-plain-said"
      >
        {{ plain.said.line }}
      </p>
      <p
        v-else-if="plain.reach === 'asking'"
        class="printer-opening__text"
        role="status"
        data-tid="printer-opening-plain-asking"
      >
        {{ askingText }}
      </p>
      <p
        v-if="canConnectAnyway"
        class="printer-opening__text"
        data-tid="printer-opening-risk"
      >
        {{ riskText }}
      </p>
      <p
        v-if="!why.pending"
        class="printer-opening__text"
        data-tid="printer-opening-fix"
      >
        {{ why.fix }}
      </p>
      <p
        v-if="stopGoes"
        class="printer-opening__text"
        data-tid="printer-opening-stop-goes"
      >
        {{ stopText }}
      </p>
      <p
        v-if="canConnectAnyway"
        class="printer-opening__text"
        data-tid="printer-opening-kept"
      >
        {{ keptText }}
      </p>
      <!-- The secure way that needs no network first, the way without encryption last (Jack, 24 Dec 2026, KAN-13413). -->
      <div class="printer-opening__actions">
        <bluetooth-way
          v-if="wanted"
          :want="wanted"
          note="Bluetooth is secure and needs no network."
          @done="onBluetooth"
        />
        <v-btn
          text
          data-tid="printer-opening-retry"
          @click="retry"
        >
          Try again
        </v-btn>
        <v-btn
          v-if="linkId"
          text
          data-tid="printer-opening-link"
          @click="linking = true"
        >
          Link to your account
        </v-btn>
        <link-printer-dialog
          v-if="linking"
          v-model="linking"
          :initial-printer-id="linkId"
        />
        <v-btn
          text
          to="/"
        >
          All printers
        </v-btn>
        <v-btn
          v-if="canConnectAnyway"
          outlined
          data-tid="printer-opening-anyway"
          @click="connectAnyway"
        >
          {{ anywayText }}
        </v-btn>
      </div>
      <p
        v-if="plain.looking"
        class="printer-opening__text mt-4"
        role="status"
        data-tid="printer-opening-still"
      >
        We keep trying the secure connection. If it answers, {{ plain.label }} opens by itself.
      </p>
      <p
        v-else-if="plain.gaveUp"
        class="printer-opening__text mt-4"
        role="status"
        data-tid="printer-opening-gave-up"
      >
        We've stopped trying the secure connection. "Try again" starts anew.
      </p>
    </template>

    <template v-else-if="error">
      <v-icon
        x-large
        class="mb-4 printer-opening__icon"
      >
        $alertCircle
      </v-icon>
      <h2 class="printer-opening__title">
        {{ errorTitle }}
      </h2>
      <p
        v-if="offline"
        class="printer-opening__text"
        data-tid="printer-opening-offline"
      >
        It reconnects by itself when the network is back.
      </p>
      <p
        v-else
        class="printer-opening__text"
      >
        {{ error }}
      </p>
      <div class="printer-opening__actions">
        <bluetooth-way
          v-if="wanted && !pairingOffer && !locked"
          :want="wanted"
          :label="chooseAgain ? 'Try again' : undefined"
          @done="onBluetooth"
        />
        <v-btn
          v-if="fallbackUrl"
          text
          :href="fallbackUrl"
        >
          Open its own page
        </v-btn>
        <v-btn
          v-if="notOpened && notOpened.link"
          text
          data-tid="printer-opening-link"
          @click="linking = true"
        >
          Link to your account
        </v-btn>
        <link-printer-dialog
          v-if="linking"
          v-model="linking"
          :initial-printer-id="notOpened ? notOpened.link : null"
        />
        <v-btn
          v-if="pairingOffer"
          color="primary"
          data-tid="pair-offer"
          @click="pair"
        >
          Pair this browser
        </v-btn>
        <v-btn
          v-if="!chooseAgain || !bluetoothHere"
          :text="!ask"
          :color="ask ? 'primary' : undefined"
          data-tid="printer-opening-retry"
          @click="retry"
        >
          {{ ask ? notOpened && notOpened.action || 'Open' : 'Try again' }}
        </v-btn>
        <v-btn
          text
          to="/"
        >
          All printers
        </v-btn>
      </div>
    </template>

    <template v-else>
      <v-progress-circular
        indeterminate
        size="40"
        width="3"
        color="primary"
        class="mb-4"
      />
      <h2 class="printer-opening__title">
        {{ presence === 'reconnecting' ? 'Reconnecting…' : `Opening ${name}…` }}
      </h2>
      <p
        v-if="checking"
        class="printer-opening__text"
        role="status"
        data-tid="printer-opening-checking"
      >
        {{ checkingText }}
      </p>
      <!-- The search goes on; nobody has to wait for its end to choose the way that needs no network. -->
      <bluetooth-way
        v-if="wanted && takesLong && !locked"
        :want="wanted"
        data-tid="printer-opening-long"
        @done="onBluetooth"
      />
    </template>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import PrinterAccessRequest from '@/components/share/PrinterAccessRequest.vue'
import BluetoothWay from './BluetoothWay.vue'
import { deviceOffline, networkState, offlineLine } from '@/services/connection/network'
import { openingStands } from '@/services/connection/standing'
import { activationState } from '@/services/muon-cloud/activate'
import { cloudState, reachablePrinters } from '@/services/muon-cloud/state'
import { consolePresence, type CloudPresence } from '@/services/muon-cloud/presence'
import { startPairing } from '@/services/muon-ble/pairing'
import { CHECKING_RIGHTS } from '@/services/muon-ble/granted-role'
import { bluetoothLinkUp } from '@/services/muon-ble/link'
import { foreignRegistry } from '@/services/foreign-printers/registry'
import { activeSlug, openChosen, openPrinterAt, printerPagesState, printerPath, resolveSlug, unsavedFor, type PlainOffer } from '@/services/printer-pages'
import { bluetoothWay, keyOf, type BluetoothOutcome, type WantedPrinter } from '@/services/muon-cloud/bluetooth-way'
import { bluetoothProgressText } from '@/services/muon-ble/progress'
import { bluetoothWhy } from '@/services/muon-ble/unavailable'
import { insecureLine, PLAIN_RISK, plainKept, STOP_GOES, whyNotSecure, whyWords } from '@/services/muon-cloud/why-not-secure'
import { LNA_PREPROMPT } from '@/services/muon-cloud/direct-address'
import { PAGE_AFTER_MS } from '@/services/muon-cloud/secure-tries'
import { discoveryState } from '@/services/muon-cloud/discovery'

/**
 * Shown on a printer's page while Fluidd is on another printer: opening the
 * one the address names, or why it can't. Never the last printer's page under
 * this printer's address.
 */
@Component({ components: { BluetoothWay, PrinterAccessRequest, LinkPrinterDialog: () => import('@/components/muon-cloud/LinkPrinterDialog.vue') } })
export default class PrinterOpening extends Vue {
  @Prop({ type: String, required: true })
  readonly slug!: string

  linking = false
  /** The spinner has stood for a few seconds: the Bluetooth way is offered beside it. */
  takesLong = false
  longTimer: ReturnType<typeof setTimeout> | null = null

  readonly checkingText = CHECKING_RIGHTS

  /** Connected, and the printer has not answered yet: it may still be starting (KAN-12957). */
  get checking (): boolean {
    const target = resolveSlug(this.slug)
    return target?.kind === 'cloud' && activationState.checking === target.printerId && bluetoothLinkUp(target.printerId)
  }

  /** The printer this page is for, as the browser's Bluetooth list can tell it. Null where nothing here says which it is. */
  get wanted (): WantedPrinter | null {
    const plain = this.notOpened?.plain
    if (plain) return { id: plain.id, name: plain.label }
    const target = resolveSlug(this.slug)
    if (target?.kind === 'cloud') return { id: target.printerId, name: this.name }
    if (target?.kind === 'local') return { id: target.instance.endpointId ?? null, name: this.name }
    const listed = target ? null : unsavedFor(this.slug)
    // Nobody here knows it: its address still says its name, `wellie-c120`.
    return target ? null : listed ? { id: listed.id, name: listed.name } : { id: null, name: this.slug }
  }

  get short (): string {
    return (this.wanted?.name ?? this.name).split(/\s*·\s*/)[0]
  }

  get overBluetooth (): boolean {
    return bluetoothWay.phase === 'connecting' && !!this.wanted && bluetoothWay.key === keyOf(this.wanted)
  }

  get bluetoothLine (): string {
    return bluetoothProgressText() ?? 'This can take a few seconds.'
  }

  /** It was open over Bluetooth, and only the person can choose it for this page again (activate.ts). */
  get chooseAgain (): boolean {
    return !!activationState.choose && activationState.choose === this.wanted?.id
  }

  get bluetoothHere (): boolean {
    return !bluetoothWhy()
  }

  /** Its owner lets only certain people in, over Bluetooth too. */
  get locked (): boolean {
    const id = this.wanted?.id?.toLowerCase()
    return !!id && discoveryState.cloud.some(p => p.printerId.toLowerCase() === id && p.access === 'locked')
  }

  /** After the press: the printer's own page, under the name it is open by now, or what is left to choose from. */
  onBluetooth (outcome: BluetoothOutcome) {
    const active = activeSlug()
    if (outcome === 'opened' && active && active !== this.slug) this.$router?.replace(printerPath(active)).catch(() => {})
    // The press ended the search over the network, and the page doesn't say that it goes on.
    const plain = this.notOpened?.plain
    if (outcome === 'failed' && plain) Object.assign(plain, { looking: false, gaveUp: true })
  }

  get spinning (): boolean {
    return !this.overBluetooth && !this.unreadable && !this.looking && !this.choices && !this.missing && !this.refusal && !this.plain && !this.error
  }

  @Watch('spinning', { immediate: true })
  @Watch('slug')
  onSpinning () {
    if (this.longTimer) clearTimeout(this.longTimer)
    this.takesLong = false
    this.longTimer = this.spinning ? setTimeout(() => { this.takesLong = true }, PAGE_AFTER_MS) : null
  }

  beforeDestroy () {
    if (this.longTimer) clearTimeout(this.longTimer)
    openingStands.now = false
  }

  get errorTitle (): string {
    if (this.offline) return this.offlineText
    if (this.notOpened?.trying) return `Opening ${this.name}…`
    if (this.notOpened?.action) return this.name
    if (this.chooseAgain) return `${this.short} isn't connected`
    if (this.presence === 'offline') return 'Offline'
    return this.ask ? `Open ${this.name}?` : `Couldn't open ${this.name}`
  }

  get presence (): CloudPresence {
    const target = resolveSlug(this.slug)
    const printer = target?.kind === 'cloud' ? cloudState.printers.find(p => p.id === target.printerId) : undefined
    const status = printer ? cloudState.status[printer.id] : undefined
    return printer ? consolePresence(printer, status?.updatedAt ?? Date.now()) : 'online'
  }

  get name (): string {
    const target = resolveSlug(this.slug)
    if (target?.kind === 'local') return target.instance.name || this.slug
    if (target?.kind === 'cloud') return reachablePrinters().find(p => p.id === target.printerId)?.name ?? this.slug
    return this.slug
  }

  /** Only once the account's printers are known: one of them may be it. */
  get missing (): boolean {
    // Not while the saved browser-only printers are still being read: one of them may be it (KAN-9701).
    return printerPagesState.missing === this.slug && cloudState.ready && !foreignRegistry.loading &&
      !activationState.switching && !this.$store?.state.socket?.connecting && !resolveSlug(this.slug)
  }

  /** The saved browser-only printers could not be read: not "not found" (KAN-9701). */
  get unreadable (): boolean {
    return foreignRegistry.unreadable && printerPagesState.missing === this.slug
  }

  readAgain () {
    import('@/services/foreign-printers/load').then(load => load.retryForeignRecords()).catch(() => {})
  }

  get looking (): boolean {
    return printerPagesState.looking === this.slug
  }

  get choices () {
    return printerPagesState.choices?.slug === this.slug ? printerPagesState.choices : null
  }

  choose (printerId: string) {
    openChosen(this.slug, printerId).catch(() => {})
  }

  get refusal () {
    return printerPagesState.refused?.slug === this.slug ? printerPagesState.refused : null
  }

  get error (): string | null {
    // An offer to connect another way outranks why the last way failed (KAN-12763).
    if (activationState.switching) return null
    return this.notOpened?.action ? this.notOpened.line : activationState.error ?? this.notOpened?.line ?? null
  }

  /** Why this address's printer was not opened over the network, or that it waits for a click (KAN-12442). */
  get notOpened () {
    const n = printerPagesState.notOpened
    return n?.slug === this.slug || (n && resolveSlug(this.slug)?.slug === n.slug) ? n : null
  }

  /** What the button that goes without encryption says. None, and there is no such button. */
  get anywayText (): string | null {
    return this.notOpened?.action ?? null
  }

  /** The printer to offer linking for, where it is not on the account. */
  get linkId (): string | null {
    return this.notOpened?.link ?? null
  }

  /** There is no secure way in, and the page offers to go without (KAN-13413). */
  get plain (): PlainOffer | null {
    const plain = this.notOpened?.plain ?? null
    // It does not answer on this network either, and Muon3D has said more about it (that it is off, say).
    return plain?.reach === 'no' && activationState.error ? null : plain
  }

  /** The reason, from what is known at this moment: it changes while the page stands. */
  get why () {
    return { ...whyWords(this.plain!.id, this.plain!.label), pending: whyNotSecure(this.plain!.id) === 'pending' }
  }

  get elsewhere (): boolean {
    return whyNotSecure(this.plain!.id) === 'elsewhere'
  }

  /** "Can be opened" only once it has answered there. */
  get insecureTitle (): string {
    return insecureLine(this.plain!.id, this.plain!.label, this.plain!.reach === 'yes')
  }

  /** Not while the browser's own question is open, nor for a printer that does not answer there. */
  get canConnectAnyway (): boolean {
    return !!this.plain && !!this.anywayText && !['asking', 'no'].includes(this.plain.reach)
  }

  /**
   * Whether the stop in the bar can really go out now: the browser lets this page reach the printer, and it has just said
   * who it is. For a locked printer the page makes no such promise (KAN-12749).
   */
  get stopGoes (): boolean {
    const id = this.plain!.id?.toLowerCase()
    const locked = discoveryState.cloud.some(p => p.printerId.toLowerCase() === id && p.access === 'locked')
    return this.plain!.reach === 'yes' && !locked
  }

  readonly askingText = LNA_PREPROMPT
  readonly riskText = PLAIN_RISK
  readonly stopText = STOP_GOES

  get keptText (): string {
    return plainKept(this.plain!.label)
  }

  /** The person's own choice to go without encryption, and the only thing that is. */
  connectAnyway () {
    activationState.error = null
    openPrinterAt(this.slug, true, true).catch(() => {})
  }

  get ask (): boolean {
    return !!this.notOpened?.action || (!activationState.error && !!this.notOpened?.ask)
  }

  /** No network on this device: say that, never that the printer could not be opened. */
  get offline (): boolean {
    return deviceOffline()
  }

  /** Nothing is on its way: the page gives a reason, or asks. The header goes by it (services/connection/standing.ts). */
  get stands (): boolean {
    if (this.overBluetooth || this.unreadable || this.looking || this.offline || this.notOpened?.trying) return false
    return !!(this.choices || this.missing || this.refusal || this.plain || this.error)
  }

  @Watch('stands', { immediate: true })
  onStands (stands: boolean) {
    openingStands.now = stands
  }

  /** No network at all. Without the internet alone the printer can still be reached, and its page says so (KAN-13413). */
  get noNetwork (): boolean {
    return !networkState.online
  }

  get offlineText (): string {
    return offlineLine()
  }

  get fallbackUrl (): string | null {
    return activationState.fallbackUrl ?? (activationState.error ? null : this.notOpened?.page ?? null)
  }

  /** The printer that refused this browser over Bluetooth, when it is the one this page opens. */
  get pairingOffer (): string | null {
    const target = resolveSlug(this.slug)
    const id = activationState.pairing
    return id && target?.kind === 'cloud' && target.printerId === id ? id : null
  }

  pair () {
    if (this.pairingOffer) startPairing(this.pairingOffer).catch(() => {})
  }

  /**
   * The printer was switched on while this page said it could not open it
   * (Jack, 17 Nov, KAN-3783): the account's printer list says online now, so
   * open it again, with no refresh and no click. Only on the change to online,
   * so a printer that is online and still fails to open is not retried in a loop.
   */
  @Watch('presence')
  onPresence (now: CloudPresence, was: CloudPresence) {
    if (now !== 'online' || was === 'online') return
    if (!this.error || this.pairingOffer || resolveSlug(this.slug)?.kind !== 'cloud') return
    activationState.error = null
    openPrinterAt(this.slug).catch(() => {})
  }

  /** The person pressed Open, or Try again. */
  retry () {
    activationState.error = null
    openPrinterAt(this.slug, true).catch(() => {})
  }
}
</script>

<style lang="scss" scoped>
.printer-opening {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  min-height: 60vh;
  padding: 24px;
}

.printer-opening__icon {
  opacity: .6;
}

.printer-opening__title {
  font-size: 22px;
  font-weight: 600;
  margin-bottom: 8px;
}

.printer-opening__title--long {
  max-width: 560px;
  font-size: 20px;
  line-height: 1.35;
}

.printer-opening__text {
  max-width: 440px;
  opacity: .75;
  margin-bottom: 20px;
}

.printer-opening__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: center;
}

// The Bluetooth way has a row to itself: it is the first thing to try.
.printer-opening__actions > .bluetooth-way {
  flex: 1 0 100%;
}
</style>
