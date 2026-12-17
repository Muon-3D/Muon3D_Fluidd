<template>
  <div
    class="printers"
    :class="{ 'printers--phone': isMobileViewport, 'printers--home-cards': homeGrid }"
  >
    <deletion-notice
      v-if="deletionPending"
      tid="printers-deletion"
    />
    <div
      v-if="homeGrid && cloudListProblem"
      class="home-note home-note--error"
      role="alert"
    >
      Couldn't load your cloud printers.
      <a
        href="/"
        @click.prevent="retryCloudPrinters"
      >Try again</a>
      <code v-if="cloudListProblem.code">{{ cloudListProblem.code }}</code>
    </div>
    <p
      v-if="foreignUnreadable"
      class="home-note"
      role="status"
      data-tid="foreign-unreadable"
    >
      Couldn't read this browser's saved printers.
      <a
        href="#"
        @click.prevent="readForeignAgain"
      >Try again</a>
    </p>
    <p
      v-if="homeGrid && !online"
      class="home-note home-note--offline"
      role="status"
    >
      You're offline. Cloud printers will come back when you're online.
    </p>
    <p
      v-if="bluetoothBusy"
      class="home-note"
      role="status"
      data-tid="bluetooth-progress"
    >
      {{ nearby.choosing ? 'Looking for your Bluetooth printer…' : 'Connecting over Bluetooth…' }}
    </p>
    <div
      v-if="homeGrid && waitingForDirectory"
      class="printers__grid printers__grid--card"
      aria-busy="true"
    >
      <div
        v-for="n in 3"
        :key="n"
        class="home-skeleton"
      />
    </div>
    <!-- First run keeps discovery results in the panel until a printer is saved. -->
    <printers-welcome
      v-if="showWelcome && !foreignLoading && !foreignUnreadable && !(homeGrid && !directoryReady)"
      :signed-in="!!account"
      :searching="searching"
      :count="page.found.length"
      :network="scanNetwork || ''"
      :bluetooth-search="bluetoothSearch"
      :bluetooth-off="bluetoothOff"
      :bluetooth-why="bluetoothWhy"
      :blocked-by-page="!!blockedByPage"
      :scanning="scanBusy"
      :connecting="bluetoothBusy"
      @connect-bluetooth="onConnectOverBluetooth"
      @rescan="rescan"
      @scan="onScan"
      @setup="openAddSheet"
      @look-nearby="onLookNearby"
      @address="instanceDialogOpen = true"
      @sign-in="accountDialog = true"
      @find-printer="openFind"
    >
      <template #results>
        <div
          v-if="lockedFound.length"
          class="printers__grid printers__grid--card"
          data-tid="welcome-locked"
        >
          <locked-printer-card
            v-for="tile in lockedFound"
            :key="tile.key"
            :name="tile.name"
            :printer-key="tile.key"
            :asked="requests[tile.entry.endpointId ?? ''] === 'asked'"
            :busy="requests[tile.entry.endpointId ?? ''] === 'sending'"
            @ask="requestPermission(tile)"
          />
        </div>
        <found-list
          v-if="addableFound.length"
          :tiles="addableFound"
          :actions-for="foundActionsFor"
          :busy-key="openingKey"
          :steps-for="connectSteps"
          first-run
          @action="onFoundRow"
          @cancel="onFoundCancel"
        />
      </template>
      <template #hint>
        <nearby-empty-hint
          :secure="pageIsSecure()"
          :checked="nearbyChecked"
          :count="nearbyCount"
          :signed-in="!!account"
          @sign-in="accountDialog = true"
          @address="instanceDialogOpen = true"
        />
      </template>
    </printers-welcome>

    <template v-else-if="!showWelcome">
      <printers-header
        :view="view"
        :show-view="!!page.counts.printers"
        :bluetooth-search="bluetoothSearch"
        :bluetooth-off="bluetoothOff"
        :connecting="bluetoothBusy"
        :bluetooth-why="bluetoothWhy"
        @update:view="setView"
        @connect-bluetooth="onConnectOverBluetooth"
      />
      <printers-status-strip
        v-if="page.counts.printers > 0"
        v-model="statusFilter"
        :items="statusStrip.items"
      />
      <scan-results />

      <nearby-empty-hint
        :secure="pageIsSecure()"
        :checked="nearbyChecked"
        :count="nearbyCount"
        :signed-in="!!account"
        @sign-in="accountDialog = true"
        @address="instanceDialogOpen = true"
      />

      <p
        v-if="searching && !page.found.length"
        role="status"
        class="printers__looking"
        data-tid="printers-looking"
      >
        <v-progress-circular
          indeterminate
          size="11"
          width="2"
        />
        Looking{{ scanNetwork ? ` on ${scanNetwork}` : '' }} for printers…
      </p>
      <p
        v-if="blockedByPage"
        class="note"
        data-tid="blocked-by-page"
      >
        This browser won't let this page reach printers by their IP address, because the page was opened by
        name. Add a printer by its name instead, as shown on its screen, such as muon-walnut-8987.
      </p>

      <div
        v-if="lanAnswers.length"
        class="printers__looking"
        role="status"
        data-tid="mdns-answers"
      >
        {{ lanAnswers.join(' · ') }}
      </div>
      <printer-tile-grid
        mode="open"
        :page="page"
        :variant="tileVariant"
        :filter="statusFilter"
        :finishing-keys="statusStrip.finishingKeys"
        :show-ghost="!account && view === 'cards'"
        :found-cards="foundCards"
        :requests="requests"
        :home-grid="v3 && !!homeCards"
        :card-props-for="cardPropsFor"
        :control-busy="controlBusy"
        :mobile="isMobileViewport"
        :actions-for="actionsFor"
        :found-actions-for="foundActionsFor"
        :offline-actions-for="offlineActionsFor"
        :connect-steps="connectSteps"
        :opening-key="openingKey"
        :can-group="canGroup"
        :dragging="dragging"
        :drop-target="dropTarget"
        :searching="searching"
        :scan-network="scanNetwork"
        :mixed-content-blocked="mixedContentBlocked"
        :mixed-content-note="mixedContentNote"
        @request-access="requestPermission"
        @open="openEntry"
        @card-action="onCardAction"
        @quick-action="onQuickAction"
        @sign-in="accountDialog = true"
        @find-printer="openFind"
        @action="onAction"
        @found-action="onFoundRow"
        @found-cancel="onFoundCancel"
        @open-foreign="openForeign"
        @forget-foreign="forgetForeignPrinter"
        @offline-action="onOfflineRow"
        @drag-start="onDragStart"
        @drag-end="onDragEnd"
        @drag-over="onDragOver"
        @drag-leave="dropTarget = null"
        @drop="onDrop"
      />

      <!-- Nothing matches: say so, and how to get back, in every view. -->
      <div
        v-if="!deletionPending && statusFilter !== 'all' && !anyShown"
        class="printers__none"
        data-tid="printers-none"
      >
        <template v-if="homeGrid">
          <b>No printers match this filter.</b>
          <a
            href="/"
            @click.prevent="clearFilters"
          >Show all</a>
        </template>
        <template v-else>
          <span class="printers__none-icon"><frame-icon name="search" /></span>
          <b>No printers match this filter</b>
          <button
            type="button"
            class="btn btn--sm"
            @click="clearFilters"
          >
            Show all printers
          </button>
        </template>
      </div>

      <div
        v-if="!account && view !== 'cards'"
        class="inset"
      >
        <frame-icon name="cloud" />
        <span class="inset__text">
          Sign in to reach these from anywhere, sort them into groups and hear when a print finishes.
          <span class="dim">Optional.</span>
        </span>
        <button
          type="button"
          class="btn btn--sm"
          data-tid="sign-in"
          @click="accountDialog = true"
        >
          Sign in
        </button>
      </div>
    </template>

    <p
      v-if="notice"
      class="note"
      data-tid="route-notice"
    >
      {{ notice }}
      <a
        v-if="noticeLink"
        :href="noticeLink"
        data-tid="notice-link"
      >{{ noticeLink }}</a>
    </p>
    <printer-route-problem
      :problem="routeProblem"
      :ask="askMuonLocal"
      @choose="onProblemChoice"
      @cancel="cancelMuonLocal"
    />
    <div
      v-if="nearby.error"
      class="note note--error"
      role="alert"
      data-tid="nearby-error"
    >
      <p class="note__line">
        {{ nearby.error }}
        <button
          type="button"
          class="note__retry"
          data-tid="nearby-retry"
          @click="nearby.retryConnect ? onConnectOverBluetooth() : onLookNearby()"
        >
          Try again
        </button>
      </p>
      <details
        v-if="nearby.errorDetail"
        class="note__details"
      >
        <summary>Details</summary>
        <code>{{ nearby.errorDetail }}</code>
      </details>
    </div>
    <p
      v-if="activationError"
      class="note note--error"
    >
      {{ activationError }}
      <template v-if="activationFallback">
        <a :href="activationFallback">Open the printer's own page</a> instead.
      </template>
    </p>

    <add-printer-sheet
      v-if="addSheetOpen || addSheetMounted"
      v-model="addSheetOpen"
      :bluetooth-search="bluetoothSearch"
      :bluetooth-off="bluetoothOff"
      :bluetooth-why="bluetoothWhy"
      :searching="searching"
      :network="scanNetwork || ''"
      :found="page.found.length"
      @look-nearby="addSheetOpen = false; onLookNearby()"
      @rescan="rescan"
      @address="addSheetOpen = false; instanceDialogOpen = true"
      @hook:mounted="addSheetMounted = true"
    />
    <find-printer-popup
      v-if="findOpen"
      v-model="findOpen"
      :searching="findSearching"
      :bluetooth-search="bluetoothSearch"
      :network="scanNetwork || ''"
      :found="foundChoices"
      @search="rescan"
      @bluetooth="onConnectOverBluetooth"
      @connect="onFindConnect"
      @address="onFindAddress"
      @setup="findOpen = false; addSheetOpen = true"
    />
    <add-instance-dialog
      v-if="instanceDialogOpen"
      v-model="instanceDialogOpen"
      :initial-url="instanceInitialUrl"
      :found="foundChoices"
      :searching="searching"
      @resolve="openInstance"
      @pick="onPickFound"
      @saved="refreshForeignPrinters"
    />
    <cloud-account-dialog
      v-if="accountDialog"
      v-model="accountDialog"
      @signed-in="onSignedIn"
    />
    <link-printer-dialog
      v-if="linkDialog"
      v-model="linkDialog"
      :initial-printer-id="linkPrinterId"
      :initial-host="linkHost"
    />
    <access-request-dialog
      v-if="accessDialog && accessAsk && accessClient"
      v-model="accessDialog"
      :client="accessClient"
      :ask="accessAsk"
      :printer-name="accessName"
      @answered="onAccessAnswered"
    />
    <bluetooth-setup-dialog
      v-if="setupDialog && setupPrinter"
      v-model="setupDialog"
      :printer="setupPrinter"
      :connect-requested="setupForConnect"
      @finished="rescan"
      @pair="pairNearbyPrinter($event, undefined, true)"
    />
  </div>
</template>

<script lang="ts">
import { visibleInterval } from '@/util/visible-interval'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import PrintersPageMixin from '@/mixins/printers-page'
import BrowserMixin from '@/mixins/browser'
import { cloudState, saveLayout } from '@/services/muon-cloud/state'
import { abortSweep, discoverPrinters, discoveryState, lanAddresses, pageIsSecure, refreshCloudNearby, refreshKnownPrinters, refreshLanStatus } from '@/services/muon-cloud/discovery'
import { afterFirstPaint } from '@/services/startup/idle'
import { savedUpdates, type DirectoryEntry } from '@/services/muon-cloud/directory'
import { startNearby, stopNearby } from '@/services/muon-ble/nearby'
import { printerHomePath, foreignSlugForId } from '@/services/printer-pages'
import { saveSnapshotPrinters, snapshotPrinter } from '@/services/startup/snapshot'
import {
  type PrinterTile,
  type TileGroup
} from '@/services/printers-page/model'
import {
  answeredLabel,
  buildStatusStrip,
  matchesStatusFilter,
  parseViewQuery,
  stripCandidateTiles,
  viewToQuery,
  type GridFilter,
  type PrintersViewMode,
  type StatusStripModel
} from '@/services/printers-page/grid'
import { EventBus } from '@/eventBus'
import { eventTargetIsContentEditable } from '@/util/event-helpers'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import LinkPrinterDialog from '@/components/muon-cloud/LinkPrinterDialog.vue'
import AccessRequestDialog from '@/components/muon-access/AccessRequestDialog.vue'
import PrintersHeader from '@/components/printers/PrintersHeader.vue'
import PrintersStatusStrip from '@/components/printers/PrintersStatusStrip.vue'
import { searchRunning } from '@/components/printers/find/find-state'
import PrintersWelcome from '@/components/printers/PrintersWelcome.vue'
import NearbyEmptyHint from '@/components/printers/NearbyEmptyHint.vue'
import PrinterRouteProblem from '@/components/muon-cloud/PrinterRouteProblem.vue'
import FoundList from '@/components/printers/FoundList.vue'
import ScanResults from '@/components/printers/ScanResults.vue'
import PrinterTileGrid from '@/components/printers/PrinterTileGrid.vue'
import { controlHomeV3 } from '@/services/flags'
import type { HomeCardAction } from '@/components/printers/HomeCard.vue'
import { cloudControlBlocked } from '@/components/printers/home-card-menu'
import type { FoundChoice } from '@/components/common/AddInstanceDialog.vue'
import { foreignRegistry } from '@/services/foreign-printers/registry'
import { loadForeign, connectAll, forget as forgetForeign } from '@/services/foreign-printers/live'

type View = PrintersViewMode

/** How often the printers already known are asked again while the page is open. */
const HEALTH_EVERY_MS = 15_000
/** How often what the printers found on this network are doing is read again: a print moves. */
const STATUS_EVERY_MS = 3_000
const SKELETON_DELAY_MS = 300 // SPEC 4.11
const FOUND_OUTLINE_MS = 6000 // SPEC 4.4
const CLOUD_LIST_GRACE_MS = 1500
const VIEW_KEY = 'muon3d.printers.view'

function readView (): View {
  try {
    const v = localStorage.getItem(VIEW_KEY)
    // 'bench' was a third view, now gone: it is read as the grid and saved over (KAN-9882).
    if (v === 'bench') localStorage.setItem(VIEW_KEY, 'cards')
    return v === 'list' ? v : 'cards'
  } catch {
    return 'cards'
  }
}

/**
 * Printers (`/`): every printer, in one place (U1, U6). Active prints stay in their groups.
 * With nothing saved yet, the page welcomes
 * and helps find the first printer.
 */
@Component({
  components: {
    DeletionNotice: () => import('@/components/account/DeletionNotice.vue'),
    CloudAccountDialog,
    LinkPrinterDialog,
    BluetoothSetupDialog: () => import('@/components/muon-ble/BluetoothSetupDialog.vue'),
    AccessRequestDialog,
    PrintersHeader,
    PrintersStatusStrip,
    PrintersWelcome,
    NearbyEmptyHint,
    FoundList,
    LockedPrinterCard: () => import('@/components/share/LockedPrinterCard.vue'),
    ScanResults,
    PrinterRouteProblem,
    AddPrinterSheet: () => import('@/components/printers/AddPrinterSheet.vue'),
    PrinterTileGrid,
    FindPrinterPopup: () => import('@/components/printers/find/FindPrinterPopup.vue')
  }
})
export default class Printers extends Mixins(PrintersPageMixin, BrowserMixin) {
  statusFilter: GridFilter = 'all'
  /** A print control was just used: the next one waits a moment (a double click is one). */
  controlBusy = false
  view: View = readView()
  online = navigator.onLine
  skeletonDelayPassed = false
  skeletonDelay: number | undefined = undefined
  cloudListProblem: { code: string } | null = null
  cloudListRetryAccount: Printers['account'] = null
  cardJobsKey: string | null = null
  cardJobsAsk = 0
  /** The ask whose open reported success through afterOpen (an already-open printer returns nothing). */
  cardJobsOpened = 0
  homeCards: typeof import('@/components/printers/HomeCard.vue').homeCardActions | null = null
  foundKeys: string[] = []
  foundHighlight: string | null = null
  foundTimeout: number | undefined = undefined
  cloudListTimeout: number | undefined = undefined

  addSheetOpen = false
  addSheetMounted = false
  findOpen = false
  /** The link that opened the find popup, so focus goes back to it. */
  findTrigger: HTMLElement | null = null
  /** The IP address typed in the find popup, for the add-by-address dialog to start with. */
  instanceInitialUrl = ''
  dragging: string | null = null
  dropTarget: string | null = null
  timer: (() => void) | null = null
  /** Set on destroy, so a sweep still waiting for the first paint doesn't start. */
  gone = false
  statusTimer: (() => void) | null = null

  openAddSheet () {
    this.addSheetOpen = true
  }

  created () {
    EventBus.bus.$on('printers-add', this.openAddSheet)
    EventBus.bus.$on('printers-scan', this.onScan)
    const queryView = parseViewQuery(this.$route?.query?.view)
    if (queryView) this.view = queryView
    if (this.v3) {
      window.addEventListener('online', this.onNetworkChange)
      window.addEventListener('offline', this.onNetworkChange)
      this.skeletonDelay = window.setTimeout(() => { this.skeletonDelayPassed = true }, SKELETON_DELAY_MS)
    }
    loadForeign().then(() => connectAll()).catch(() => {})
    if (new URLSearchParams(location.search).get('addPrinter') === '1') this.instanceDialogOpen = true
    // The console's list of printers on this network is one request, and its
    // printers are read at once. The sweep is 500 and more (every address on
    // two or three networks): it waits until the page has painted, so it
    // doesn't hold up the first load's own requests (KAN-525, 14 Oct 2026).
    refreshCloudNearby().catch(() => {})
    afterFirstPaint(() => {
      if (!this.gone) discoverPrinters(false, { nearby: false }).catch(() => {})
    })
    startNearby().catch(() => {})
    this.timer = visibleInterval(() => { refreshKnownPrinters().catch(() => {}) }, HEALTH_EVERY_MS)
    this.statusTimer = visibleInterval(() => { refreshLanStatus().catch(() => {}) }, STATUS_EVERY_MS)
    window.addEventListener('keydown', this.onDigit)
  }

  beforeDestroy () {
    EventBus.bus.$off('printers-add', this.openAddSheet)
    EventBus.bus.$off('printers-scan', this.onScan)
    this.gone = true
    window.clearTimeout(this.skeletonDelay)
    window.clearTimeout(this.foundTimeout)
    window.clearTimeout(this.cloudListTimeout)
    window.removeEventListener('online', this.onNetworkChange)
    window.removeEventListener('offline', this.onNetworkChange)
    this.timer?.()
    this.statusTimer?.()
    window.removeEventListener('keydown', this.onDigit)
    abortSweep()
    stopNearby()
  }

  /** The printers in the groups, in the order shown, each once: 1 to 9 open them. */
  get numbered (): PrinterTile[] {
    const seen = new Set<string>()
    const out: PrinterTile[] = []
    for (const g of this.shownGroups) {
      for (const t of this.groupTiles[g.id]) {
        if (!seen.has(t.key)) {
          seen.add(t.key)
          out.push(t)
        }
      }
    }
    return out
  }

  onDigit (event: KeyboardEvent) {
    if (!this.$store.state.config.uiSettings.general.enableKeyboardShortcuts) return
    if (event.ctrlKey || event.metaKey || event.altKey || eventTargetIsContentEditable(event)) return
    if (!/^[1-9]$/.test(event.key)) return
    const tile = this.numbered[Number(event.key) - 1]
    if (!tile) return
    event.preventDefault()
    this.openEntry(tile.entry)
  }

  /** Send a plain open to Overview. A card action that asks for a specific page handles the navigation itself. */
  afterOpen () {
    if (this.cardJobsKey) {
      this.cardJobsOpened = this.cardJobsAsk
      return
    }
    this.$router.push(printerHomePath()).catch(() => {})
  }

  /**
   * Open the requested printer before showing Jobs or System. A superseded open can still succeed,
   * so only the latest card action gets to navigate.
   */
  async openCardEntry (entry: DirectoryEntry, page?: 'jobs' | 'details') {
    if (!page) {
      // A plain open is the latest ask: an earlier Start print no longer takes the person to its Jobs page.
      this.cardJobsAsk++
      this.cardJobsKey = null
      return this.openEntry(entry)
    }
    if (this.openingKey) return
    const ask = ++this.cardJobsAsk
    this.cardJobsKey = entry.key
    try {
      const opened = await this.openEntry(entry)
      // An already-open printer answers through afterOpen and returns nothing.
      if ((opened || this.cardJobsOpened === ask) && ask === this.cardJobsAsk) this.pushCardPage(page)
      return opened || this.cardJobsOpened === ask
    } finally {
      if (ask === this.cardJobsAsk) this.cardJobsKey = null
    }
  }

  pushCardPage (page: 'jobs' | 'details') {
    const home = printerHomePath()
    if (page === 'jobs') {
      this.$router.push(home !== '/' ? `${home}/jobs` : home).catch(() => {})
      return
    }
    this.$router.push(home === '/' ? '/system' : `${home}/system`).catch(() => {})
  }

  get v3 () {
    return controlHomeV3(this.$store.state.config.hostConfig)
  }

  get homeGrid () {
    return this.v3 && this.view === 'cards'
  }

  @Watch('v3', { immediate: true })
  async loadHomeCards (enabled: boolean) {
    if (enabled && !this.homeCards) this.homeCards = (await import('@/components/printers/HomeCard.vue')).homeCardActions
  }

  get directoryReady () {
    return (cloudState.ready && !this.foreignLoading) || this.page.counts.printers > 0 || this.page.found.length > 0
  }

  get foreignUnreadable (): boolean {
    return foreignRegistry.unreadable
  }

  readForeignAgain () {
    import('@/services/foreign-printers/load').then(load => load.retryForeignRecords()).catch(() => {})
  }

  /** KAN-9701: the saved browser-only printers are not read yet: not "none", so no empty state. */
  get foreignLoading (): boolean {
    return foreignRegistry.loading
  }

  get waitingForDirectory () {
    return this.skeletonDelayPassed && !this.directoryReady
  }

  onNetworkChange () {
    this.online = navigator.onLine
  }

  get missingCloudListAccount () {
    return this.homeGrid && cloudState.ready && !cloudState.printersAsOf && this.online ? this.account : null
  }

  @Watch('missingCloudListAccount', { immediate: true })
  checkCloudList (account: Printers['account'], previous?: Printers['account']) {
    if (!this.account || cloudState.printersAsOf || (account && previous && account !== previous)) this.cloudListProblem = null
    // The page's own refresh is usually still reading the list when the account first settles: ask again only
    // if it has not landed by then (a second GET on every first load was the cost of asking at once).
    window.clearTimeout(this.cloudListTimeout)
    if (account) {
      this.cloudListTimeout = window.setTimeout(() => {
        if (!this.gone && this.missingCloudListAccount) this.retryCloudPrinters()
      }, CLOUD_LIST_GRACE_MS)
    }
  }

  async retryCloudPrinters () {
    const account = this.account
    if (!account || this.cloudListRetryAccount === account) return
    this.cloudListRetryAccount = account
    try {
      const { retryCloudPrinters } = (await import('@/components/printers/HomeCard.vue')).homeCardActions
      await retryCloudPrinters(this, account)
    } finally {
      if (this.cloudListRetryAccount === account) this.cloudListRetryAccount = null
    }
  }

  /** Card order also determines which stills load eagerly. */
  get cardTiles () {
    return [...this.shownGroups.flatMap(group => this.groupTiles[group.id]), ...this.foundCards, ...this.offlineShown]
  }

  get cardModels () {
    const module = this.homeCards
    return module
      ? this.cardTiles.map((tile, index) => module.homeCardModel(
        tile, !!this.account, this.online, index < 6, tile.key === this.foundHighlight
      ))
      : []
  }

  get cardModelsByKey () {
    return Object.fromEntries(this.cardModels.map(model => [model.tile.key, model]))
  }

  /** The props a HomeCard needs for one tile (the grid renders the cards). */
  cardPropsFor (tile: PrinterTile) {
    const card = this.cardModelsByKey[tile.key]
    if (!card) return null
    const busy = this.openingKey === tile.key
    return {
      ...card,
      connectionFacts: {
        ...card.connectionFacts,
        linkedElsewhere: tile.entry.linkedTo === 'other',
        canPrefer: !!(tile.entry.cloud?.id ?? tile.entry.endpointId),
        canPair: !!(tile.entry.cloud?.id ?? tile.entry.endpointId ?? tile.entry.nearby?.advert),
        attempt: (busy ? this.openingRoute : null) ?? card.connectionFacts.attempt,
        bleScan: this.pairingCardKey === tile.key ? { state: 'pairing' } : card.connectionFacts.bleScan
      },
      busy,
      canGroup: this.canGroup,
      href: this.$router.resolve(card.path).href,
      menuContext: this.homeCards?.cardMenuContext(this, card, busy)
    }
  }

  @Watch('page.found', { immediate: true })
  onDiscoveredCards (tiles: PrinterTile[], previous?: PrinterTile[]) {
    if (!this.v3) return
    if (!previous) {
      // Printers already there when the page opens are not "newly found".
      this.foundKeys.push(...tiles.map(tile => tile.key))
      return
    }
    const newest = tiles.filter(tile => !this.foundKeys.includes(tile.key)).pop()
    if (!newest) return
    this.foundKeys.push(...tiles.map(tile => tile.key).filter(key => !this.foundKeys.includes(key)))
    this.foundHighlight = newest.key
    window.clearTimeout(this.foundTimeout)
    this.foundTimeout = window.setTimeout(() => { this.foundHighlight = null }, FOUND_OUTLINE_MS)
  }

  onCardAction (tile: PrinterTile, action: HomeCardAction) {
    return this.homeCards?.activate(this, tile, action)
  }

  openForeign (tile: PrinterTile) {
    const slug = foreignSlugForId(tile.entry.foreign!.record.id)
    if (slug) this.$router.push(`/${slug}`).catch(() => {})
  }

  async forgetForeignPrinter (tile: PrinterTile) {
    const name = tile.entry.foreign!.record.name
    if (await this.$confirm(`Control forgets ${name} in this browser.`, { title: `Forget ${name}?`, buttonTrueText: 'Forget', danger: true })) {
      await forgetForeign(tile.entry.foreign!.record.id)
    }
  }

  async refreshForeignPrinters () {
    const live = await import('@/services/foreign-printers/live')
    await live.refreshForeign()
    await live.connectAll()
  }

  /** The tiles kept for the next load's cached view (KAN-525), saved a second after the page settles. */
  snapshotTimer = 0

  @Watch('page')
  onPageSnapshot () {
    clearTimeout(this.snapshotTimer)
    this.snapshotTimer = window.setTimeout(() => {
      const tiles = [
        this.page.groups.map(g => g.tiles),
        this.page.found,
        this.page.offline
      ].flat(2)
      const seen = new Set<string>()
      saveSnapshotPrinters(tiles.filter(t => t.key && !seen.has(t.key) && !!seen.add(t.key)).map(snapshotPrinter))
    }, 1000)
  }

  /** Status strip counts and finishing-soon set (V3-SPEC §1.6). */
  get statusStrip (): StatusStripModel {
    const tiles = stripCandidateTiles(this.page.groups, this.page.offline, this.page.other)
    return buildStatusStrip(tiles, this.page.found.length)
  }

  matches (tile: PrinterTile): boolean {
    return matchesStatusFilter(tile, this.statusFilter, this.statusStrip.finishingKeys)
  }

  clearFilters () {
    this.statusFilter = 'all'
  }

  readonly pageIsSecure = pageIsSecure

  /** The service's nearby list has been read (KAN-9478). */
  get nearbyChecked (): boolean {
    return discoveryState.cloudChecked
  }

  get nearbyCount (): number {
    return discoveryState.cloud.length
  }

  @Watch('page.found.length')
  onNearbyCount (count: number) {
    if (!count && this.statusFilter === 'nearby') this.statusFilter = 'all'
  }

  get showWelcome (): boolean {
    return this.page.welcome
  }

  /** A group's printers matching the status filter. */
  filtered (tiles: PrinterTile[]): PrinterTile[] {
    return tiles.filter(t => this.matches(t))
  }

  /** Each group's printers matching the status filter, worked out once per change rather than on every render. */
  get groupTiles (): Record<string, PrinterTile[]> {
    const tiles: Record<string, PrinterTile[]> = {}
    for (const g of this.page.groups) tiles[g.id] = this.filtered(g.tiles)
    return tiles
  }

  get shownGroups (): TileGroup[] {
    return this.page.groups.filter(g => {
      if (this.groupTiles[g.id].length) return true
      if (this.statusFilter !== 'all') return false
      // Yours stay (to drop into); "Not in a group" only while dragging.
      return g.editable || (g.id === 'ungrouped' && !!this.dragging)
    })
  }

  get lanAnswers () {
    if (!this.searching) return []
    return this.foundShown.flatMap(({ entry }) => {
      const lan = entry.lan
      if (lan?.answerMs == null) return []
      return [[lan.mdnsHost || lan.host, answeredLabel(lan.answerMs)].filter(Boolean).join(' ')]
    })
  }

  get foundShown (): PrinterTile[] {
    return this.page.found.filter(t => this.matches(t))
  }

  requests: Record<string, 'sending' | 'asked'> = {}

  @Watch('account.id')
  clearRequests () {
    this.requests = {}
  }

  async requestPermission (tile: PrinterTile) {
    const id = tile.entry.endpointId
    if (!id || tile.entry.beside?.access !== 'locked' || this.requests[id]) return
    if (!this.account) {
      this.accountDialog = true
      return
    }
    const requests = this.requests
    this.$set(requests, id, 'sending')
    try {
      const { accountApi } = await import('@/services/account/api')
      if (requests !== this.requests || this.gone) return
      await accountApi.requestAccess(id)
      this.$set(requests, id, 'asked')
    } catch {
      this.$delete(requests, id)
      if (requests === this.requests) this.notice = 'Could not ask for permission. Try again.'
    }
  }

  /** First run: a printer locked by its owner is still listed, with a request button (never an Add). */
  get lockedFound (): PrinterTile[] {
    return this.page.found.filter(tile => tile.entry.beside?.access === 'locked')
  }

  get addableFound (): PrinterTile[] {
    return this.page.found.filter(tile => tile.entry.beside?.access !== 'locked')
  }

  get foundCards (): PrinterTile[] {
    return this.foundShown.filter(tile => tile.entry.row?.action === 'open')
  }

  get otherShown (): PrinterTile[] {
    return this.page.other.filter(t => this.matches(t))
  }

  get offlineShown (): PrinterTile[] {
    return this.page.offline.filter(t => this.matches(t))
  }

  get anyShown (): boolean {
    return !!(this.shownGroups.length || this.foundShown.length || this.otherShown.length || this.offlineShown.length)
  }

  /** Grid or List, on every size. */
  get tileVariant (): 'card' | 'row' {
    return this.view === 'list' ? 'row' : 'card'
  }

  /** Pause, resume or stop the print on the printer Fluidd is on, once per click however fast it is clicked. */
  control (action: () => unknown) {
    if (this.controlBusy) return
    this.controlBusy = true
    Promise.resolve(action.call(this)).catch(() => {}).finally(() => {
      window.setTimeout(() => { this.controlBusy = false }, 1200)
    })
  }

  @Watch('$route.query.view')
  onViewQueryChange (raw: unknown) {
    const parsed = parseViewQuery(raw)
    if (parsed && parsed !== this.view) this.view = parsed
  }

  setView (view: View) {
    this.view = view
    try {
      localStorage.setItem(VIEW_KEY, view)
    } catch {
      // The choice holds for this visit.
    }
    const nextQuery = viewToQuery(view)
    if (this.$router && this.$route && this.$route.query?.view !== nextQuery) {
      this.$router.replace({ query: { ...this.$route.query, view: nextQuery } }).catch(() => {})
    }
  }

  onQuickAction (tile: PrinterTile, action: 'pause' | 'resume' | 'start') {
    // Defence in depth for the hidden Pause/Resume button (KAN-10019): a role that is not operator or owner, or an absent one, never pauses or resumes.
    if ((action === 'pause' || action === 'resume') && cloudControlBlocked(tile.entry.cloud)) return
    if (action === 'pause') {
      if (tile.entry.active) return this.control(this.pausePrint)
      return this.openEntry(tile.entry)
    }
    if (action === 'resume') {
      if (tile.entry.active) return this.control(this.resumePrint)
      return this.openEntry(tile.entry)
    }
    if (action === 'start') {
      if (tile.entry.active) {
        const home = printerHomePath()
        this.$router.push(home === '/' ? '/' : `${home}/jobs`).catch(() => {})
        return
      }
      return this.openEntry(tile.entry)
    }
  }

  /** What Add a printer offers in one tap: the printers found here that it can open. */
  get foundChoices (): FoundChoice[] {
    return this.page.found
      .filter(t => t.entry.row?.action === 'open' && !!t.entry.host)
      .map(t => ({ key: t.key, name: t.name, detail: t.entry.host ?? t.detail }))
  }

  /** The popup's search: the scan, or the nearby list still being read (all there is on the hosted page). */
  get findSearching (): boolean {
    return searchRunning({ scanning: this.searching, cloudChecked: this.nearbyChecked })
  }

  @Watch('instanceDialogOpen')
  onInstanceDialogClosed (open: boolean) {
    if (!open) this.instanceInitialUrl = ''
  }

  openFind (trigger?: HTMLElement) {
    this.findTrigger = trigger ?? null
    this.findOpen = true
  }

  @Watch('findOpen')
  onFindClosed (open: boolean) {
    if (open) return
    const trigger = this.findTrigger
    this.findTrigger = null
    // After the dialog has gone, back to the link if it is still on the page.
    this.$nextTick(() => { if (trigger?.isConnected) trigger.focus() })
  }

  onFindAddress (host: string) {
    this.findOpen = false
    this.instanceInitialUrl = host
    this.instanceDialogOpen = true
  }

  /** The find popup's Connect: close it, then open the printer as the page always does. */
  onFindConnect (key: string) {
    this.findOpen = false
    this.onPickFound(key)
  }

  /** A printer being opened (by Connect, or over Bluetooth) closes the popup. */
  @Watch('openingKey')
  onOpeningForFind (key: string | null) {
    if (key) this.findOpen = false
  }

  onPickFound (key: string) {
    const tile = this.page.found.find(t => t.key === key)
    if (tile) this.openFoundEntry(tile.entry)
  }

  // -- groups (the account's, U6) --------------------------------------------

  get canGroup (): boolean {
    return !!this.account && !this.deletionPending
  }

  persistGroups (groups: Array<{ id: string, name: string, printers: string[] }>) {
    saveLayout({ ...cloudState.layout, groups })
  }

  onDragStart (tile: PrinterTile) {
    this.dragging = tile.key
  }

  onDragEnd () {
    this.dragging = null
    this.dropTarget = null
  }

  onDragOver (g: TileGroup) {
    if (this.dragging && (g.editable || g.id === 'ungrouped')) this.dropTarget = g.id
  }

  /** Into one of your groups, or out of them all onto Not in a group. */
  onDrop (g: TileGroup) {
    const entry = this.page.groups.flatMap(group => group.tiles).find(tile => tile.key === this.dragging)?.entry
    this.onDragEnd()
    if (!entry || !(g.editable || g.id === 'ungrouped')) return
    this.moveToGroup(entry, g.id)
  }

  moveToGroup (entry: DirectoryEntry, group: string) {
    if (!this.canGroup || !this.account) return
    if (!entry.cloud) {
      // Never send browser addresses or unlinked printers to the account layout.
      try {
        this.$store.commit('config/setLocalGroup', { saved: entry.saved, accountId: this.account.id, group })
      } catch {
        this.notice = `Could not move ${entry.name} in this browser.`
      }
      return
    }
    const id = entry.cloud.id
    const groups = cloudState.layout.groups.map(x => ({ ...x, printers: x.printers.filter(p => p !== id) }))
    const target = groups.find(x => x.id === group)
    if (target) target.printers.push(id)
    this.persistGroups(groups)
  }

  // -- keeping saved printers current ----------------------------------------

  /** A saved printer said who it is, or moved: keep the saved entry up to date. */
  @Watch('savedFound', { immediate: true })
  onFound () {
    for (const update of savedUpdates(this.savedInstances, discoveryState.found, !!discoveryState.blockedByPage)) {
      this.$store.dispatch('config/relocateInstance', update)
    }
  }

  get savedFound () {
    return discoveryState.found.map(l => `${l.endpointId}@${lanAddresses(l).join(',')}`).join(';')
  }
}
</script>

<style lang="scss" src="@/components/printers/printers-ui.scss"></style>

<style lang="scss" scoped>
  .printers {
    display: flex;
    flex-direction: column;
    gap: 24px;
    width: 100%;
    // The page's own container already gives the 24 px side margin of storyboard 2.1.
    padding: 12px 0 40px;
    color: var(--m3d-text);
  }

  .printers--phone {
    gap: 20px;
    padding: 4px 8px 24px;
  }

  .printers__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 16px;
    align-items: start;
  }

  .home-skeleton {
    aspect-ratio: 1;
    border-radius: var(--m3d-radius-md);
    background: var(--m3d-surface);
  }

  @media (prefers-reduced-motion: no-preference) {
    html:not(.m3d-reduced-motion) .home-skeleton {
      background-image: linear-gradient(90deg, var(--m3d-surface), var(--m3d-fill-2), var(--m3d-surface));
      background-size: 200% 100%;
      animation: home-skeleton-shimmer calc(2 * var(--m3d-motion-camera)) linear infinite;
    }
  }

  @keyframes home-skeleton-shimmer {
    to { background-position: -200% 0; }
  }

  // -- states -----------------------------------------------------------------

  .printers__none {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 40px 16px;
    color: var(--m3d-text-muted);
    text-align: center;

    b {
      color: var(--m3d-text);
      font-size: 16px;
    }
  }

  .printers__none-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 56px;
    height: 56px;
    border-radius: 16px;
    background: var(--m3d-surface-2);
  }

  p.printers__looking {
    margin: 0;
  }

  .printers__looking {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .printers__secure {
    margin: 0;
    color: var(--m3d-text-muted);

    a {
      display: block;
      margin-top: 4px;
    }
  }

  .foreign-warning {
    margin: 0;
    color: var(--m3d-warning);
  }

  .inset {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 14px 16px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
  }

  .inset__text {
    flex: 1 1 240px;
    font-size: 14px;
  }

</style>
