<template>
  <div
    class="printer-opening"
    data-tid="printer-opening"
  >
    <no-way-line
      :target="stopTarget"
      :name="short"
    />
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

    <template v-else-if="looking && !slow">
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
        {{ choices.rows.length === 1 ? 'Is this the printer you want?' : `More than one printer here is called ${slug}` }}
      </h2>
      <p
        class="printer-opening__text"
        data-tid="printer-opening-which"
      >
        {{ choices.rows.length === 1 ? `${choices.rows[0].label}, number ending in ${choices.rows[0].printerId.slice(-4)}` : 'Choose the one you want.' }}
      </p>
      <div class="printer-opening__actions">
        <v-btn
          v-for="c in choices.rows"
          :key="c.printerId"
          :disabled="c.locked"
          data-tid="printer-opening-choice"
          @click="choose(c.printerId)"
        >
          {{ choices.rows.length === 1 ? (c.locked ? 'Locked' : 'Open') : c.locked ? `${c.label} (locked)` : c.label }}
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

    <!--
      No secure way in (KAN-13413). In the page, never over it: the emergency stop in the bar stays as it is. Jack, 24 Dec
      2026: at a glance. One line, one button, and the reason only for who asks for it; it was six paragraphs.
    -->
    <template v-else-if="plain && !noNetwork">
      <h2
        class="printer-opening__title printer-opening__title--long"
        data-tid="printer-opening-insecure"
      >
        {{ listingHelp ? listingHelp.title : head.title }}
      </h2>
      <p
        v-if="listingHelp"
        class="printer-opening__line"
        data-tid="listing-help"
      >
        {{ listingHelp.line }}
      </p>
      <p
        v-if="plain.reach === 'asking'"
        class="printer-opening__line"
        role="status"
        data-tid="printer-opening-plain-asking"
      >
        {{ askingText }}
      </p>
      <p
        v-else-if="!listingHelp && head.line"
        class="printer-opening__line"
        data-tid="printer-opening-line"
      >
        {{ head.line }}
      </p>
      <button
        type="button"
        class="printer-opening__why"
        :aria-expanded="whyOpen ? 'true' : 'false'"
        aria-controls="printer-opening-why"
        data-tid="printer-opening-why"
        @click="whyOpen = !whyOpen"
      >
        Why?
      </button>
      <div
        v-show="whyOpen"
        id="printer-opening-why"
        class="printer-opening__reason"
        data-tid="printer-opening-reason"
      >
        <p>{{ head.reason }}</p>
        <p
          v-if="plain.said && !elsewhere && !listingHelp"
          data-tid="printer-opening-plain-said"
        >
          {{ plain.said.line }}
        </p>
        <p data-tid="printer-opening-fix">
          {{ why.fix }}
        </p>
        <p
          v-if="canConnectAnyway"
          data-tid="printer-opening-kept-long"
        >
          {{ keptText }}
        </p>
      </div>

      <!-- The secure way that needs no network first, the way without encryption last (Jack, 24 Dec 2026). -->
      <div class="printer-opening__main">
        <bluetooth-way
          v-if="wanted && main === 'bluetooth'"
          :want="wanted"
          note="Secure, and needs no network."
          @done="onBluetooth"
        />
        <template v-else>
          <button
            type="button"
            class="cbtn cbtn--primary"
            :data-tid="main === 'link' ? 'printer-opening-link' : 'printer-opening-retry'"
            @click="main === 'link' ? linking = true : retry()"
          >
            {{ main === 'link' ? 'Link to your account' : 'Try again' }}
          </button>
          <bluetooth-way
            v-if="wanted"
            :want="wanted"
          />
        </template>
      </div>
      <div class="printer-opening__quiet">
        <v-btn
          v-if="main !== 'retry'"
          text
          small
          data-tid="printer-opening-retry"
          @click="retry"
        >
          <v-progress-circular
            v-if="plain.looking"
            indeterminate
            size="12"
            width="2"
            class="mr-2"
            aria-hidden="true"
            data-tid="printer-opening-trying"
          />
          Try again
        </v-btn>
        <v-btn
          v-if="linkId && main !== 'link'"
          text
          small
          data-tid="printer-opening-link"
          @click="linking = true"
        >
          Link to your account
        </v-btn>
        <v-btn
          text
          small
          to="/"
        >
          All printers
        </v-btn>
      </div>
      <link-printer-dialog
        v-if="linking"
        v-model="linking"
        :initial-printer-id="linkId"
      />
      <div
        v-if="canConnectAnyway"
        class="printer-opening__anyway"
      >
        <v-btn
          outlined
          small
          data-tid="printer-opening-anyway"
          @click="connectAnyway"
        >
          {{ anywayText }}
        </v-btn>
        <!-- What it risks is read before the press, beside the button: never only behind "Why?". -->
        <small data-tid="printer-opening-risk">{{ riskText }}</small>
        <small data-tid="printer-opening-kept">This tab remembers it for an hour.</small>
      </div>
      <small
        v-if="stopGoes"
        class="printer-opening__stop"
        data-tid="printer-opening-stop-goes"
      >{{ stopText }}</small>
      <!-- The small moving sign at "Try again", for who can't see it. -->
      <span
        v-if="plain.looking"
        class="printer-opening__said-only"
        role="status"
        data-tid="printer-opening-still"
      >We keep trying the secure connection. If it answers, {{ plain.label }} opens by itself.</span>
      <span
        v-else-if="plain.gaveUp"
        class="printer-opening__said-only"
        role="status"
        data-tid="printer-opening-gave-up"
      >We've stopped trying the secure connection. "Try again" starts anew.</span>
    </template>

    <template v-else-if="error || slow">
      <v-icon
        x-large
        class="mb-4 printer-opening__icon"
      >
        $alertCircle
      </v-icon>
      <h2 class="printer-opening__title">
        {{ listingHelp ? listingHelp.title : errorTitle }}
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
        :data-tid="listingHelp ? 'listing-help' : undefined"
      >
        {{ listingHelp ? listingHelp.line : error || slowLine }}
      </p>
      <div class="printer-opening__actions">
        <bluetooth-way
          v-if="wanted && !pairingOffer && !locked"
          :want="wanted"
          :label="chooseAgain ? 'Try again' : undefined"
          @done="onBluetooth"
        />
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
          v-if="!slow && (!chooseAgain || !bluetoothHere)"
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
      <!-- The last way, under all the others, and only ever a question. -->
      <printer-route-problem
        v-if="notOpened && notOpened.muonLocal && muonLocalAsked"
        :ask="true"
        @cancel="muonLocalAsked = false"
      />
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
        {{ listingHelp ? listingHelp.title : presence === 'reconnecting' ? 'Reconnecting…' : `Opening ${name}…` }}
      </h2>
      <p
        v-if="listingHelp"
        class="printer-opening__text"
        data-tid="listing-help"
        role="status"
      >
        {{ listingHelp.line }}
      </p>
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
import PrinterRouteProblem from './PrinterRouteProblem.vue'
import { deviceOffline, networkState, offlineLine } from '@/services/connection/network'
import { openingStands } from '@/services/connection/standing'
import { stillTryingLine } from '@/services/muon-cloud/ways-in'
import { activationState } from '@/services/muon-cloud/activate'
import { retryAuto } from '@/services/muon-cloud/route-choice'
import { cloudState } from '@/services/muon-cloud/state'
import { consolePresence, type CloudPresence } from '@/services/muon-cloud/presence'
import { startPairing } from '@/services/muon-ble/pairing'
import { CHECKING_RIGHTS } from '@/services/muon-ble/granted-role'
import { bluetoothLinkUp } from '@/services/muon-ble/link'
import { foreignRegistry } from '@/services/foreign-printers/registry'
import { activeSlug, nameOnPage, openChosen, openPrinterAt, printerOnPage, printerPagesState, printerPath, resolveSlug, unsavedFor, type PlainOffer } from '@/services/printer-pages'
import { bluetoothWay, keyOf, mayBeKnown, type BluetoothOutcome, type WantedPrinter } from '@/services/muon-cloud/bluetooth-way'
import { bluetoothProgressText } from '@/services/muon-ble/progress'
import { bluetoothWhy } from '@/services/muon-ble/unavailable'
import { pageHead, PLAIN_RISK, plainKept, STOP_GOES, whyNotSecure, whyWords, type PageHead } from '@/services/muon-cloud/why-not-secure'
import { LNA_PREPROMPT } from '@/services/muon-cloud/direct-address'
import { hotspotPossible, listingFailed, listingLabel, listingLimit, listingText, type LocalAccess } from '@/services/muon-cloud/listing'
import { CLOUD_NEARBY_TTL_MS, hasLiveLocalEvidence, presenceClock } from '@/services/muon-cloud/local-presence'
import { PAGE_AFTER_MS, triesOf } from '@/services/muon-cloud/secure-tries'
import { discoveryState, localNetworkPermission } from '@/services/muon-cloud/discovery'
import { openPrinter, type StopTarget } from '@/services/control/emergency-stop'
import { setLoadingPage, waitedFor } from '@/services/control/loading-page'
import { printerNames } from '@/services/control/printer-names'
import NoWayLine from '@/components/layout/NoWayLine.vue'

/**
 * Shown on a printer's page while Fluidd is on another printer: opening the
 * one the address names, or why it can't. Never the last printer's page under
 * this printer's address.
 */
@Component({ components: { NoWayLine, BluetoothWay, PrinterAccessRequest, PrinterRouteProblem, LinkPrinterDialog: () => import('@/components/muon-cloud/LinkPrinterDialog.vue') } })
export default class PrinterOpening extends Vue {
  @Prop({ type: String, required: true })
  readonly slug!: string

  linking = false
  /** Not after "Cancel", until the next failure. */
  muonLocalAsked = true

  @Watch('notOpened')
  onNotOpened () {
    this.muonLocalAsked = true
  }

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
    // The one the page names and its stop is for (KAN-13412): never the name of one with the key of another.
    const target = printerOnPage(this.slug)
    const id = target?.kind === 'cloud' ? target.printerId : target?.kind === 'local' ? target.instance.endpointId ?? null : null
    // What the page asks about may be a printer that its address named only for a while.
    const plain = this.notOpened?.plain
    if (plain && (!id || id.toLowerCase() === plain.id?.toLowerCase())) return { id: plain.id, name: plain.label }
    if (target && target.kind !== 'foreign') return { id, name: this.name }
    const listed = target ? null : unsavedFor(this.slug)
    // Nobody here knows it: its address still says its name, `wellie-c120`.
    return target ? null : listed ? { id: listed.id, name: listed.name } : { id: null, name: this.slug }
  }

  // A direct link can arrive before Home has queried the permission. Reading it never raises a prompt.
  linkAccess: LocalAccess = null

  get needsLinkAccess (): boolean {
    if (discoveryState.lanAccess != null || this.linkAccess !== null) return false
    if (this.listingHelp) return true
    const id = this.wanted?.id?.toLowerCase()
    if (!id) return false
    const tried = triesOf(id)
    return (tried.name === 'late' || tried.name === 'unreachable') &&
      discoveryState.cloud.some(row => !row.linked && row.printerId.toLowerCase() === id && !!row.secureName && row.secureName === tried.probed)
  }

  @Watch('needsLinkAccess', { immediate: true })
  async checkLinkAccess () {
    if (this.needsLinkAccess) {
      this.linkAccess = await localNetworkPermission()
    }
  }

  // Saved and unsaved printers can both change network. Keep the existing routing, retry, permission and consent decisions independent of this text.
  get listingHelp (): { title: string, line: string, unreachable: boolean } | null {
    if ((activationState.error && !this.plain) || this.noNetwork || this.plain?.reach === 'yes' || activationState.mismatch) return null
    const listed = printerOnPage(this.slug) ? null : unsavedFor(this.slug)
    const id = (listed?.id ?? this.wanted?.id)?.toLowerCase()
    if (!id) return null
    const row = discoveryState.cloud.find(p => p.printerId.toLowerCase() === id)
    if (!row || row.linked || row.access === 'locked' || row.access === 'yours' ||
        discoveryState.found.some(p => p.endpointId?.toLowerCase() === id) ||
        hasLiveLocalEvidence({ active: null, beside: row }) || bluetoothLinkUp(id) || cloudState.status[id]?.reachable) return null
    const access = discoveryState.lanAccess ?? this.linkAccess
    const tried = triesOf(id)
    const now = presenceClock()
    if (access === 'granted' && !discoveryState.cloudFailed && discoveryState.cloudChecked && discoveryState.cloudAt &&
        now - discoveryState.cloudAt < CLOUD_NEARBY_TTL_MS && !cloudState.printers.some(p => p.id.toLowerCase() === id) &&
        row.secureName && tried.probed === row.secureName && tried.completed && now - tried.completed < CLOUD_NEARBY_TTL_MS &&
        (tried.name === 'late' || tried.name === 'unreachable')) {
      const local = discoveryState.lastJob[id]
      const status = cloudState.status[id]
      // A failed poll advances updatedAt. Only lastContactAt dates the retained state.
      const at = status?.lastContactAt
      const idle = status?.state === 'standby' || status?.state === 'idle'
      const lastIdle = !status ? local?.idle : !!at && (!local || at > local.at ? idle : local.idle && (local.at > at || idle))
      const line = lastIdle ? [listingText('moved'), listingText('restartIdle')].join(' ') : listingText('moved')
      return { title: listingText('title', this.short), line, unreachable: true }
    }
    if (!listed) return null
    const failed = this.plain?.reach === 'no' || listingFailed(row)
    const limit = listingLimit(id, access)
    const title = limit ?? (access === null || !failed ? listingLabel(row, access) : listingText('title', listed.name.split(/\s*·\s*/)[0]))
    const hint = hotspotPossible(row.localAddrs) ? listingText('hotspot') : ''
    return { title, line: [hint, listingText('help')].filter(Boolean).join(' '), unreachable: !!limit || failed }
  }

  get short (): string {
    return (this.wanted?.name ?? this.name).split(/\s*·\s*/)[0]
  }

  /** Who the stop on this page is for, as a press would take it now. */
  stopTarget (): StopTarget | null {
    // Another page is another printer.
    return this.slug ? openPrinter(this.$store) : null
  }

  get overBluetooth (): boolean {
    return bluetoothWay.phase === 'connecting' && !!this.wanted && bluetoothWay.key === keyOf(this.wanted)
  }

  get bluetoothLine (): string {
    return bluetoothProgressText(this.short) ?? 'This can take a few seconds.'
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
    // Only from that page still: one who has gone elsewhere meanwhile stays there.
    const onThatPage = this.$route?.params?.printer === this.slug
    if (outcome === 'opened' && active && active !== this.slug && onThatPage) this.$router?.replace(printerPath(active)).catch(() => {})
    // The press ended the search over the network, and the page doesn't say that it goes on.
    const plain = this.notOpened?.plain
    if (outcome === 'failed' && plain) Object.assign(plain, { looking: false, gaveUp: true })
  }

  get spinning (): boolean {
    return !this.overBluetooth && !this.unreadable && !this.looking && !this.choices && !this.missing && !this.refusal && !(this.plain && !this.noNetwork) && !this.error
  }

  @Watch('spinning', { immediate: true })
  @Watch('slug')
  onSpinning () {
    if (this.longTimer) clearTimeout(this.longTimer)
    this.takesLong = false
    this.longTimer = this.spinning ? setTimeout(() => { this.takesLong = true }, PAGE_AFTER_MS) : null
  }

  /** KAN-15084: the words have been said. */
  said = false

  /** The printer, by each name this page has for it: the loading page's clock is for that printer. */
  get clockNames (): string[] {
    const target = printerOnPage(this.slug)
    const id = target?.kind === 'cloud' ? target.printerId : target?.kind === 'local' ? target.instance.endpointId : null
    return printerNames(this.slug, target?.kind === 'local' ? target.instance.apiUrl : null, id)
  }

  get told (): string {
    return JSON.stringify([this.loading, this.clockNames])
  }

  /** Before the words are looked at, so that another printer's page never reads the last one's clock. */
  @Watch('told', { immediate: true })
  onTold () {
    setLoadingPage(this, this.loading, this.clockNames)
  }

  @Watch('slug')
  onAnotherAddress () {
    this.said = false
    setLoadingPage(this, this.loading, this.clockNames)
    this.said = this.wordsDue
  }

  /** Never over a Bluetooth choice under way. Once said, they stay for this address. */
  get wordsDue (): boolean {
    return waitedFor(this.clockNames) && !this.overBluetooth && bluetoothWay.phase === null
  }

  @Watch('wordsDue', { immediate: true })
  onWordsDue (due: boolean) {
    if (due) this.said = true
  }

  /** The waiting page says it is still trying; the open or the search goes on. "Reconnecting…" says its own. */
  get slow (): boolean {
    return this.said && !this.overBluetooth && (this.looking || (this.spinning && (!!this.listingHelp || this.presence !== 'reconnecting')))
  }

  get slowLine (): string {
    if (this.checking) return this.checkingText
    // The secure-name line names this network: only true where the page tries the printer on it.
    return resolveSlug(this.slug)?.kind === 'cloud' ? `No answer from ${this.short} yet. Still trying.` : stillTryingLine(this.short)
  }

  /**
   * A loading page to the top bar (KAN-15082): the waiting branches of the template, in its order, except "Reconnecting…".
   */
  get loading (): boolean {
    if (this.overBluetooth) return true
    if (this.unreadable || this.slow) return false
    if (this.looking) return true
    if (this.choices || this.missing || this.refusal || (this.plain && !this.noNetwork) || this.error) return false
    // A listing can already report a failed attempt while the spinner keeps trying.
    if (this.listingHelp) return !this.listingHelp.unreachable
    return this.presence !== 'reconnecting'
  }

  beforeDestroy () {
    if (this.longTimer) clearTimeout(this.longTimer)
    openingStands.now = false
    setLoadingPage(this, false)
  }

  get errorTitle (): string {
    if (this.offline) return this.offlineText
    if (this.notOpened?.trying || (this.slow && this.presence !== 'offline')) return `Opening ${this.name}…`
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
    return nameOnPage(this.slug)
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
    return whyWords(this.plain!.id, this.plain!.label.split(/\s*·\s*/)[0])
  }

  get elsewhere (): boolean {
    return whyNotSecure(this.plain!.id) === 'elsewhere'
  }

  /** It answers this device nowhere on this network: then there is nothing to connect to anyway, either. */
  get unreachable (): boolean {
    return this.plain!.reach !== 'yes' && (this.plain!.reach === 'no' || this.elsewhere)
  }

  get head (): PageHead {
    return pageHead(this.plain!.id, this.plain!.label.split(/\s*·\s*/)[0], this.unreachable)
  }

  /** What helps most here: Bluetooth where this browser has it, else the account, else another try. */
  get main (): 'bluetooth' | 'link' | 'retry' {
    if (this.wanted && this.bluetoothHere && mayBeKnown(this.wanted)) return 'bluetooth'
    return this.linkId ? 'link' : 'retry'
  }

  /** Not while the browser's own question is open, nor for a printer that does not answer there. */
  get canConnectAnyway (): boolean {
    return !!this.plain && !!this.anywayText && this.plain.reach !== 'asking' && !this.unreachable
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
  readonly stopText = STOP_GOES
  readonly riskText = PLAIN_RISK
  whyOpen = false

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
    retryAuto(this.wanted?.id)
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

.printer-opening__line {
  max-width: 440px;
  margin-bottom: 0;
  opacity: .75;
}

.printer-opening__why {
  padding: 6px 12px;
  font-size: 14px;
  text-decoration: underline;
  text-underline-offset: 3px;
  opacity: .75;
}

.printer-opening__reason {
  max-width: 440px;
  font-size: 14px;
  opacity: .75;

  p {
    margin: 6px 0;
  }
}

.printer-opening__main {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
}

.printer-opening__quiet {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 16px;
}

.printer-opening__anyway {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin-top: 24px;

  small:first-of-type {
    margin-top: 4px;
  }
}

.printer-opening small {
  opacity: .75;
}

.printer-opening__stop {
  margin-top: 20px;
}

// Read out, not shown.
.printer-opening__said-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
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
