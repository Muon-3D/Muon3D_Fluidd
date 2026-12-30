<template>
  <div
    class="printers"
    :class="{ 'printers--phone': isMobileViewport, 'printers--home-cards': homeGrid, 'printers--holding': holdCards }"
  >
    <deletion-notice
      v-if="deletionPending"
      tid="printers-deletion"
    />
    <div
      v-if="requestPrinterId"
      class="home-note"
      data-tid="request-in-control"
    >
      <div>
        Printer {{ requestPrinterId.slice(0, 8) }}…{{ requestPrinterId.slice(-4) }}
        <printer-access-request
          :printer-id="requestPrinterId"
          @sign-in="accountDialog = true"
        />
      </div>
    </div>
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
      {{ bluetoothLine }}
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
    <!-- Nothing saved, linked or found yet: the empty state helps find the first printer. -->
    <printers-welcome
      v-if="showWelcome && !foreignLoading && !foreignUnreadable && !(homeGrid && !directoryReady)"
      :signed-in="!!account"
      :searching="searching"
      :network="scanNetwork || ''"
      :unfinished="unfinishedSearch"
      :whole="searchesWhole"
      :bluetooth-search="bluetoothSearch"
      :bluetooth-off="bluetoothOff"
      :bluetooth-why="bluetoothWhy"
      :blocked-by-page="!!blockedByPage"
      :connecting="bluetoothBusy"
      @connect-bluetooth="onConnectOverBluetooth"
      @rescan="rescan"
      @look-nearby="onLookNearby"
      @address="instanceDialogOpen = true"
      @sign-in="accountDialog = true"
      @find-printer="openFind"
    >
      <template #hint>
        <nearby-empty-hint
          :secure="pageIsSecure()"
          :checked="nearbyChecked"
          :count="nearbyCount"
          :signed-in="!!account"
          @sign-in="accountDialog = true"
        />
      </template>
    </printers-welcome>

    <template v-else-if="!showWelcome">
      <print-cards
        v-if="v3"
        :page="page"
        :small="linksSmall || lowPage"
        :class="{ 'print-cards--low': lowPage }"
      />

      <printers-header
        :summary="summary"
        :view="view"
        :show-view="!!(page.counts.printers || page.found.length)"
        :bluetooth-search="bluetoothSearch"
        :bluetooth-off="bluetoothOff"
        :connecting="bluetoothBusy"
        :bluetooth-why="bluetoothWhy"
        :links="v3 && !lowPage ? (linksSmall ? 'small' : 'full') : ''"
        @toggle-links="setLinksSmall(!linksSmall)"
        @update:view="setView"
        @connect-bluetooth="onConnectOverBluetooth"
      >
        <printers-status-strip
          v-if="page.counts.printers || page.found.length"
          v-model="statusFilter"
          :items="statusStrip.items"
        />
      </printers-header>

      <p
        v-if="blockedByPage"
        class="note"
        data-tid="blocked-by-page"
      >
        This browser won't let this page reach printers by their IP address, because the page was opened by
        name. Add a printer by its name instead, as shown on its screen, such as muon-walnut-8987.
        <button
          type="button"
          class="btn btn--sm"
          data-tid="add-by-name"
          @click="instanceDialogOpen = true"
        >
          Add by name
        </button>
      </p>

      <!-- Printing now leads: a printer shows in one place, so groups say which of theirs print above. -->
      <printers-section
        v-if="printingNow.length"
        title="Printing now"
        :count="printingNow.length"
        :note="nextToFinish || ''"
        data-tid="printing-now"
      >
        <printing-now-card
          v-if="printingNow.length === 1 && !isMobileViewport"
          :key="printingNow[0].key"
          :tile="printingNow[0]"
          variant="wide"
          :thumbnail="thumbnailFor(printingNow[0])"
          :controllable="canControlPrintingNow(printingNow[0])"
          :busy="controlBusy"
          :opening="openingKey === printingNow[0].key"
          @open="openEntry(printingNow[0].entry)"
          @pause="controlPrintingNow(printingNow[0], pausePrint)"
          @resume="controlPrintingNow(printingNow[0], resumePrint)"
          @stop="controlPrintingNow(printingNow[0], cancelPrint)"
        />
        <div
          v-else
          class="printers__now"
        >
          <printing-now-card
            v-for="tile in printingNow"
            :key="tile.key"
            :tile="tile"
            variant="card"
            :thumbnail="thumbnailFor(tile)"
            :controllable="canControlPrintingNow(tile)"
            :busy="controlBusy"
            :opening="openingKey === tile.key"
            @open="openEntry(tile.entry)"
            @pause="controlPrintingNow(tile, pausePrint)"
            @resume="controlPrintingNow(tile, resumePrint)"
            @stop="controlPrintingNow(tile, cancelPrint)"
          />
        </div>
      </printers-section>

      <!-- Your groups, then the printers saved in this browser. -->
      <printer-tile-grid
        mode="open"
        :page="page"
        :variant="tileVariant"
        :filter="statusFilter"
        :browser-online="online"
        :finishing-keys="statusStrip.finishingKeys"
        :show-ghost="!account && view === 'cards'"
        :found-cards="foundCards"
        :home-grid="v3 && !!homeCards"
        :card-props-for="cardPropsFor"
        :control-busy="controlBusy"
        :mobile="isMobileViewport"
        :actions-for="tileActions"
        :found-actions-for="tileRowActions"
        :offline-actions-for="tileRowActions"
        :connect-steps="connectSteps"
        :opening-key="openingKey"
        :can-group="canGroup"
        :dragging="dragging"
        :drop-target="dropTarget"
        :renaming="renaming"
        :rename-draft="renameDraft"
        :searching="searching"
        :scan-network="scanNetwork"
        :mixed-content-blocked="mixedContentBlocked"
        :mixed-content-note="mixedContentNote"
        @open="openEntry"
        @card-action="onCardAction"
        @quick-action="onQuickAction"
        @sign-in="accountDialog = true"
        @find-printer="openFind"
        @action="onTileAction"
        @found-action="onFoundTileAction"
        @found-cancel="onFoundCancel"
        @open-foreign="openForeign"
        @forget-foreign="forgetForeignPrinter"
        @offline-action="onOfflineTileAction"
        @group-rename-start="startRename"
        @group-rename-input="onRenameInput"
        @group-rename-finish="finishRename"
        @group-rename-cancel="renaming = null"
        @group-remove="removeGroup"
        @drag-start="onDragStart"
        @drag-end="onDragEnd"
        @drag-over="onDragOver"
        @drag-leave="dropTarget = null"
        @drop="onDrop"
      />

      <!-- Under the printers: a hint never comes before one (Jack, 23 December). The search's own line comes and goes by
           itself, so it keeps its room, too: a page that gets shorter while it is scrolled to its end would move the
           printers under a finger, and a press would meet the one below (KAN-13648). -->
      <div class="printers__search-line">
        <span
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
          Looking{{ scanNetwork ? ` on ${scanNetwork}` : '' }} for printers…{{ slowSearch ? ' This can take a while. Add a printer by its name to open it at once.' : '' }}
        </span>
        <span
          v-else-if="lanAnswers.length"
          class="printers__looking"
          role="status"
          data-tid="mdns-answers"
        >{{ lanAnswers.join(' · ') }}</span>
        <span
          v-else-if="searchLeft"
          class="printers__looking"
          data-tid="printers-search-left"
        >
          {{ searchLeft }}
          <button
            type="button"
            class="printers__search-whole"
            data-tid="search-whole"
            @click="rescan"
          >
            Search the whole network
          </button>
        </span>
      </div>

      <nearby-empty-hint
        :secure="pageIsSecure()"
        :checked="nearbyChecked"
        :count="nearbyCount"
        :signed-in="!!account"
        @sign-in="accountDialog = true"
      />

      <!-- Nothing matches: say so, and how to get back, in every view. -->
      <div
        v-if="!deletionPending && statusFilter !== 'all' && !anyShown"
        class="printers__none"
        data-tid="printers-none"
      >
        <!-- The way to a printer that is not listed stays, whatever the filter hides. -->
        <button
          type="button"
          class="btn btn--sm"
          data-tid="find-printer-link"
          @click="openFindFrom"
        >
          Don't see your printer?
        </button>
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

      <button
        v-if="canGroup"
        type="button"
        class="new-group"
        data-tid="new-group"
        @click="addGroup"
      >
        <frame-icon
          name="plus"
          small
        />
        New group
      </button>
    </template>

    <p
      v-if="notice"
      ref="routeNotice"
      class="note"
      role="status"
      data-tid="route-notice"
    >
      {{ notice }}
      <a
        v-if="noticeLink"
        :href="noticeLink"
        data-tid="notice-link"
      >{{ noticeLink }}</a>
    </p>
    <same-printer-question :questions="directory.questions" />
    <printer-route-problem
      :problem="routeProblem"
      :ask="askMuonLocal"
      @sign-in="accountDialog = true"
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
      role="alert"
      data-tid="activation-error"
    >
      {{ activationError }}
    </p>

    <printer-details-dialog
      v-if="detailsTile"
      :tile="detailsTile"
      @close="detailsTile = null"
    />
    <add-printer-sheet
      v-if="addSheetOpen || addSheetMounted"
      v-model="addSheetOpen"
      :bluetooth-search="bluetoothSearch"
      :bluetooth-off="bluetoothOff"
      :bluetooth-why="bluetoothWhy"
      :searching="searching"
      :network="scanNetwork || ''"
      :unfinished="unfinishedSearch"
      :whole="searchesWhole"
      :found="page.counts.found"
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
      :unfinished="unfinishedSearch"
      :found="newFoundChoices"
      :whole="searchesWhole"
      @look="lookAgain"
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
      :expected-printer-id="linkExpectedId"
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
      @finished="lookAgain"
      @pair="pairNearbyPrinter($event, undefined, true)"
    />
  </div>
</template>

<script lang="ts">
import { namesAnotherAccount } from '@/services/muon-cloud/just-unlinked'
import { visibleInterval } from '@/util/visible-interval'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import { LNA_PREPROMPT } from '@/services/muon-cloud/direct-address'
import PrintersPageMixin from '@/mixins/printers-page'
import { networkState } from '@/services/connection/network'
import { watchPresence } from '@/services/muon-cloud/presence-watch'
import BrowserMixin from '@/mixins/browser'
import FilesMixin from '@/mixins/files'
import { sessionStamp } from '@/services/muon-cloud/api'
import { cloudPrinterConnection, cloudState, saveLayout } from '@/services/muon-cloud/state'
import { checkNewPrinters } from '@/services/muon-setup/find'
import { abortSweep, discoverPrinters, discoveryState, lanFetch, pageIsSecure, refreshCloudNearby, refreshKnownPrinters, refreshLanStatus } from '@/services/muon-cloud/discovery'
import { afterFirstPaint } from '@/services/startup/idle'
import { jobPicture } from '@/services/printers-page/pictures'
import { printerLinkState } from '@/mixins/printer-entries'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import { startNearby, stopNearby } from '@/services/muon-ble/nearby'
import { bluetoothProgressText } from '@/services/muon-ble/progress'
import { printerHomePath, foreignSlugForId } from '@/services/printer-pages'
import { sinceAllPrinters } from '@/services/printer-pages/generation'
import { saveSnapshotPrinters, snapshotPrinter } from '@/services/startup/snapshot'
import {
  canResume,
  quickStart,
  type PrinterTile,
  type TileGroup
} from '@/services/printers-page/model'
import {
  answeredLabel,
  buildStatusStrip,
  matchesStatusFilter,
  parseViewQuery,
  everyTile,
  stripCandidateTiles,
  viewToQuery,
  type GridFilter,
  type PrintersViewMode,
  type StatusStripModel
} from '@/services/printers-page/grid'
import { placed, whenStill } from '@/services/printers-page/places'
import { shortDuration } from '@/util/short-duration'
import { eventTargetIsContentEditable } from '@/util/event-helpers'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import LinkPrinterDialog from '@/components/muon-cloud/LinkPrinterDialog.vue'
import AccessRequestDialog from '@/components/muon-access/AccessRequestDialog.vue'
import PrintersHeader from '@/components/printers/PrintersHeader.vue'
import PrintersStatusStrip from '@/components/printers/PrintersStatusStrip.vue'
import PrintersSection from '@/components/printers/PrintersSection.vue'
import { alreadyListed, listedPrinters } from '@/components/printers/find/listed-printers'
import { searchRunning } from '@/components/printers/find/find-state'
import PrintersWelcome from '@/components/printers/PrintersWelcome.vue'
import NearbyEmptyHint from '@/components/printers/NearbyEmptyHint.vue'
import SamePrinterQuestion from '@/components/printers/SamePrinterQuestion.vue'
import PrinterAccessRequest from '@/components/share/PrinterAccessRequest.vue'
import PrinterRouteProblem from '@/components/muon-cloud/PrinterRouteProblem.vue'
import PrinterDetailsDialog from '@/components/printers/PrinterDetailsDialog.vue'
import PrinterTileGrid from '@/components/printers/PrinterTileGrid.vue'
import { controlHomeV3 } from '@/services/flags'
import type { HomeCardAction } from '@/components/printers/HomeCard.vue'
import PrintingNowCard from '@/components/printers/PrintingNowCard.vue'
import PrintCards from '@/components/printers/cards/PrintCards.vue'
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
/** The longest the cards wait for the account's list (KAN-12733). */
const HOLD_CARDS_MS = 2000
const FOUND_OUTLINE_MS = 6000 // SPEC 4.4
const CLOUD_LIST_GRACE_MS = 1500
const VIEW_KEY = 'muon3d.printers.view'
/** 'small' once the person has shrunk the cards above the printers to a row of links. */
const LINKS_KEY = 'muon3d.printers.links'
/** A page lower than this has no room for the cards: its printers' menus, and their stop, would start below the fold. */
const LOW_PAGE_PX = 600

function readLinksSmall (): boolean {
  try {
    return localStorage.getItem(LINKS_KEY) === 'small'
  } catch {
    return false
  }
}

/**
 * The full cards, once this tab has had them: a page opened again begins with them. Waiting again, as after the press that
 * brought the person here, drew the simple cards first and took them away a moment later (KAN-13413).
 */
let loadedHomeCards: typeof import('@/components/printers/HomeCard.vue').homeCardActions | null = null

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
 * Printers (`/`): every printer, in one place (U1, U6). What is printing
 * now leads, the whole width for one and side by side for several; then
 * your groups; then what was found on this network, large, whether or not
 * you're signed in; then what is offline. With nothing yet, it welcomes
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
    PrintersSection,
    PrintersWelcome,
    NearbyEmptyHint,
    SamePrinterQuestion,
    PrinterAccessRequest,
    PrinterRouteProblem,
    AddPrinterSheet: () => import('@/components/printers/AddPrinterSheet.vue'),
    PrinterDetailsDialog,
    PrinterTileGrid,
    FindPrinterPopup: () => import('@/components/printers/find/FindPrinterPopup.vue'),
    PrintingNowCard,
    PrintCards
  }
})
export default class Printers extends Mixins(PrintersPageMixin, BrowserMixin, FilesMixin) {
  statusFilter: GridFilter = 'all'
  /** A print control was just used: the next one waits a moment (a double click is one). */
  controlBusy = false
  unlinking = false
  view: View = readView()
  linksSmall = readLinksSmall()
  /**
   * Read once as the page opens, and again only when its width changes (a phone turned). A browser bar that slides away
   * or a keyboard changes the height alone, and must not move things under a finger.
   */
  lowPage = window.innerHeight < LOW_PAGE_PX
  private pageWidth = window.innerWidth
  stopPresence: (() => void) | null = null
  skeletonDelayPassed = false
  /**
   * KAN-12733: signed in and the account's list not in yet. No card is drawn, briefly: the list lands above the saved
   * printers, and a STOP must not move from under a finger. After HOLD_CARDS_MS the cards show whatever has arrived.
   */
  holdCards = false
  holdTimer: number | undefined = undefined
  skeletonDelay: number | undefined = undefined
  cloudListProblem: { code: string } | null = null
  cloudListRetryAccount: Printers['account'] = null
  detailsKey: string | null = null

  /** The tile the details dialog shows, read live from the page so it never outlives the printer or goes stale. */
  get detailsTile (): PrinterTile | null {
    const key = this.detailsKey
    return key ? everyTile(this.page).find(t => t.key === key) ?? null : null
  }

  set detailsTile (tile: PrinterTile | null) {
    this.detailsKey = tile?.key ?? null
  }

  /** The printer left the page: forget it, so it does not reopen the dialog if it comes back. */
  @Watch('detailsTile')
  closeGoneDetails (tile: PrinterTile | null) {
    if (!tile) this.detailsKey = null
  }

  /** Another account, or none: the printer shown belonged to the last one. */
  @Watch('account.id')
  closeDetailsOnAccountChange () {
    this.detailsKey = null
  }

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
  listedOnOpen: ReturnType<typeof listedPrinters> = []
  /** The link that opened the find popup, so focus goes back to it. */
  findTrigger: HTMLElement | null = null
  /** The IP address typed in the find popup, for the add-by-address dialog to start with. */
  instanceInitialUrl = ''
  dragging: string | null = null
  dropTarget: string | null = null
  renaming: string | null = null
  /**
   * The name being typed, kept here rather than read back from the input: a re-render of the groups (a printer going
   * offline, under load) can recreate the input, which then held the old name, and Enter saved that (#362's e2e).
   */
  renameDraft = ''
  timer: (() => void) | null = null
  /** Set on destroy, so a sweep still waiting for the first paint doesn't start. */
  gone = false
  statusTimer: (() => void) | null = null

  // A link from the printer is only a prompt. Never send a request on navigation.
  get requestPrinterId (): string | null {
    const id = this.$route?.query?.requestAccess
    return typeof id === 'string' && /^[0-9a-f]{64}$/i.test(id) ? id.toLowerCase() : null
  }

  onPageResize () {
    // Zoomed (two fingers, or a field zooming in by itself) a new width is no turn of the phone: asked again once it isn't.
    // With some room: after zooming back Safari may leave a scale like 1.0003, which must count as not zoomed.
    if (Math.abs((window.visualViewport?.scale ?? 1) - 1) > 0.01) return
    if (window.innerWidth === this.pageWidth) return
    this.pageWidth = window.innerWidth
    this.lowPage = window.innerHeight < LOW_PAGE_PX
  }

  created () {
    window.addEventListener('resize', this.onPageResize)
    window.visualViewport?.addEventListener('resize', this.onPageResize)
    const queryView = parseViewQuery(this.$route?.query?.view)
    if (queryView) this.view = queryView
    if (this.v3) {
      this.skeletonDelay = window.setTimeout(() => { this.skeletonDelayPassed = true }, SKELETON_DELAY_MS)
    }
    if (sessionStamp() && !cloudState.printersAsOf && !cloudState.ready) {
      this.holdCards = true
      this.holdTimer = window.setTimeout(() => { this.holdCards = false }, HOLD_CARDS_MS)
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
    this.stopPresence = watchPresence()
    this.timer = visibleInterval(() => { refreshKnownPrinters().catch(() => {}) }, HEALTH_EVERY_MS)
    this.statusTimer = visibleInterval(() => { refreshLanStatus().catch(() => {}) }, STATUS_EVERY_MS)
    window.addEventListener('keydown', this.onDigit)
  }

  beforeDestroy () {
    this.gone = true
    window.removeEventListener('resize', this.onPageResize)
    window.visualViewport?.removeEventListener('resize', this.onPageResize)
    window.clearTimeout(this.skeletonDelay)
    window.clearTimeout(this.holdTimer)
    window.clearTimeout(this.foundTimeout)
    window.clearTimeout(this.cloudListTimeout)
    this.stopPresence?.()
    this.stopPresence = null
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
    for (const t of this.printingNow) {
      if (!seen.has(t.key)) {
        seen.add(t.key)
        out.push(t)
      }
    }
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
   * Open the requested printer before showing Jobs. A superseded open can still succeed,
   * so only the latest card action gets to navigate.
   */
  async openCardEntry (entry: DirectoryEntry, page?: 'jobs') {
    if (!page) {
      // A plain open is the latest ask: an earlier Start print no longer takes the person to its Jobs page.
      this.cardJobsAsk++
      this.cardJobsKey = null
      return this.openEntry(entry)
    }
    if (this.openingKey) return
    const ask = ++this.cardJobsAsk
    const wanted = sinceAllPrinters()
    this.cardJobsKey = entry.key
    try {
      const opened = await this.openEntry(entry)
      // An already-open printer answers through afterOpen and returns nothing.
      if ((opened || this.cardJobsOpened === ask) && ask === this.cardJobsAsk && wanted()) this.pushJobsPage()
      return opened || this.cardJobsOpened === ask
    } finally {
      if (ask === this.cardJobsAsk) this.cardJobsKey = null
    }
  }

  pushJobsPage () {
    const home = printerHomePath()
    this.$router.push(home !== '/' ? `${home}/jobs` : home).catch(() => {})
  }

  get v3 () {
    return controlHomeV3(this.$store.state.config.hostConfig)
  }

  get gridClass (): string {
    return 'printers__grid printers__grid--card'
  }

  get homeGrid () {
    return this.v3 && this.view === 'cards'
  }

  @Watch('v3', { immediate: true })
  async loadHomeCards (enabled: boolean) {
    if (!enabled || this.homeCards) return
    if (loadedHomeCards) {
      this.homeCards = loadedHomeCards
      return
    }
    const { homeCardActions } = await import('@/components/printers/HomeCard.vue')
    loadedHomeCards = homeCardActions
    // The full cards replace the simple ones the page began with: not under a press or an open menu (KAN-13648).
    await whenStill()
    this.homeCards = homeCardActions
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

  get accountListedAt () {
    return cloudState.printersAsOf
  }

  @Watch('accountListedAt')
  onAccountListed (at: number) {
    if (at) this.holdCards = false
  }

  get accountReady () {
    return cloudState.ready
  }

  /** The list failed: nothing more is coming to wait for. */
  @Watch('accountReady')
  onAccountReady (ready: boolean) {
    if (ready) this.holdCards = false
  }

  get waitingForDirectory () {
    return this.skeletonDelayPassed && !this.directoryReady
  }

  /** The browser's own word for having a network, kept by connection/network.ts. */
  get online () {
    return networkState.online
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
    return [...this.shownGroups.flatMap(group => this.groupTiles[group.id]), ...this.foundCards, ...this.offlineShown, ...this.page.late ?? []]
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
        linkedElsewhere: namesAnotherAccount(tile.entry),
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

  get nearbyList () {
    return discoveryState.cloud
  }

  @Watch('nearbyList', { immediate: true })
  onNearbyList () {
    checkNewPrinters(this.savedInstances.map(p => p.endpointId ?? '')).catch(() => {})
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

  /** List, offline and nearby rows use the same account actions as the expanded card menu. */
  tileActions (entry: DirectoryEntry): CardAction[] {
    const actions = this.actionsFor(entry).filter(a => a.id !== 'link')
    const state = printerLinkState(entry)
    actions.push({ id: 'link', icon: '$linkPrinter', label: this.$t(`app.home_card_menu.${state}`).toString(), disabled: state !== 'link' })
    if (this.account && entry.cloud?.shared === false) {
      actions.push({ id: 'unlink', icon: '$linkPrinter', label: this.$t('app.home_card_menu.unlink').toString(), danger: true })
    }
    // Always offered, online or not: the list view's only way to what is known about a printer (KAN-12447).
    actions.push({ id: 'details', icon: '$infoOutline', label: this.$t('app.home_card_menu.details').toString() })
    return actions
  }

  tileRowActions (tile: PrinterTile) {
    return this.tileActions(tile.entry)
  }

  onOfflineTileAction (tile: PrinterTile, id: string) {
    return this.onTileAction(tile.entry, id)
  }

  /** A nearby row or card: Details and Unlink as everywhere else, the rest is the nearby printer's own (KAN-12447). */
  onFoundTileAction (tile: PrinterTile, id: string) {
    if (id === 'details' || id === 'unlink') return this.onTileAction(tile.entry, id)
    return this.onFoundRow(tile, id)
  }

  async onTileAction (entry: DirectoryEntry, id: string) {
    if (id === 'details') {
      this.detailsTile = everyTile(this.page).find(t => t.entry.key === entry.key) ?? null
      return
    }
    if (id !== 'unlink') return this.onAction(entry, id)
    const cards = this.homeCards ?? (await import('@/components/printers/HomeCard.vue')).homeCardActions
    const state = stripCandidateTiles(this.page).find(t => t.entry.key === entry.key)?.state
    return cards.unlinkHomePrinter(this, entry, entry.name, state === 'printing' || state === 'paused')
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
        this.page.printingNow,
        this.page.groups.map(g => g.tiles),
        this.page.found,
        this.page.offline
      ].flat(2)
      const seen = new Set<string>()
      saveSnapshotPrinters(tiles.filter(t => t.key && !seen.has(t.key) && !!seen.add(t.key)).map(snapshotPrinter))
    }, 1000)
  }

  /** "7 printers · 2 printing · 1 found on this network": one muted line. */
  get summary (): string {
    // The filters' own numbers, so the line and the buttons never say two things about one page.
    const n = (id: GridFilter) => this.statusStrip.items.find(item => item.id === id)?.count ?? 0
    const total = n('all')
    const parts = [total === 1 ? '1 printer' : `${total} printers`]
    if (n('printing')) parts.push(`${n('printing')} printing`)
    if (n('idle')) parts.push(`${n('idle')} ready`)
    if (n('attention')) parts.push(`${n('attention')} ${n('attention') === 1 ? 'needs' : 'need'} you`)
    if (n('offline')) parts.push(`${n('offline')} offline`)
    if (this.page.counts.found) parts.push(`${this.page.counts.found} found on this network`)
    return parts.join(' · ')
  }

  /** Status strip counts and finishing-soon set (V3-SPEC §1.6). */
  get statusStrip (): StatusStripModel {
    // Every printer on the page counts, the ones only found nearby too (KAN-12453).
    return buildStatusStrip(stripCandidateTiles(this.page), this.online)
  }

  matches (tile: PrinterTile): boolean {
    return matchesStatusFilter(placed(tile), this.statusFilter, this.statusStrip.finishingKeys, this.online)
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

  /** Nothing saved, linked or found, signed in or not: the empty state helps find the first printer. */
  get showWelcome (): boolean {
    return this.page.welcome || (!this.page.counts.printers && !this.page.found.length)
  }

  /** Printing and paused printers lead the page, and stay in their groups too, with their menu and drag. */
  get printingNow (): PrinterTile[] {
    return this.page.printingNow.filter(t => this.matches(t))
  }

  /** "next to finish: Walnut in 3m". */
  get nextToFinish (): string | null {
    const timed = this.printingNow.filter(t => t.state === 'printing' && t.job?.secondsLeft)
    if (timed.length < 2) return null
    const next = timed.reduce((a, b) => (a.job!.secondsLeft! <= b.job!.secondsLeft! ? a : b))
    return `next to finish: ${next.name} in ${shortDuration(next.job!.secondsLeft!)}`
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
      // Yours stay (to rename, remove or drop into); "Not in a group" only while dragging.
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

  get foundCards (): PrinterTile[] {
    return this.foundShown.filter(tile => placed(tile).entry.row?.action === 'open')
  }

  get otherShown (): PrinterTile[] {
    return this.page.other.filter(t => this.matches(t))
  }

  get offlineShown (): PrinterTile[] {
    return this.page.offline.filter(t => this.matches(t))
  }

  get anyShown (): boolean {
    return !!(this.printingNow.length || this.shownGroups.length || this.foundShown.length || this.otherShown.length || this.offlineShown.length)
  }

  /** Grid or List, on every size. */
  get tileVariant (): 'card' | 'row' {
    return this.view === 'list' ? 'row' : 'card'
  }

  canControlPrintingNow (tile: PrinterTile): boolean {
    return !!tile.entry.active && !cloudControlBlocked(tile.entry.cloud)
  }

  controlPrintingNow (tile: PrinterTile, action: () => unknown) {
    if (!this.canControlPrintingNow(tile)) return
    if (action === this.resumePrint && !canResume(tile, this.openingKey === tile.key, this)) return
    this.control(action)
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

  setLinksSmall (small: boolean) {
    this.linksSmall = small
    try {
      localStorage.setItem(LINKS_KEY, small ? 'small' : 'full')
    } catch {
      // The choice holds for this visit.
    }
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
      if (!canResume(tile, !!this.openingKey && this.openingKey === tile.key, this)) return
      if (tile.entry.active) return this.control(this.resumePrint)
      return this.openEntry(tile.entry)
    }
    if (action === 'start') {
      if (!quickStart(tile)) return
      if (tile.entry.active) {
        const home = printerHomePath()
        this.$router.push(home === '/' ? '/' : `${home}/jobs`).catch(() => {})
        return
      }
      return this.openEntry(tile.entry)
    }
  }

  /**
   * The part's picture: for the printer Fluidd is on, from its own store;
   * for any other, read from that printer (on this network, or through
   * Muon3D) once per file.
   */
  thumbnailFor (tile: PrinterTile): string | null {
    if (tile.entry.active) {
      const file = this.$store.state.printer.printer.current_file
      if (!file?.thumbnails?.length) return null
      return this.getThumbUrl(file, 'gcodes', file.path, true, file.modified) ?? null
    }
    const filename = tile.job?.file
    if (!filename) return null
    const lan = tile.entry.lan
    if (lan && !tile.remote) return jobPicture(`lan:${lan.apiUrl}`, filename, path => lanFetch(`${lan.apiUrl}${path}`))
    const cloud = tile.entry.cloud
    if (cloud) return jobPicture(`cloud:${cloud.id}`, filename, async path => (await cloudPrinterConnection(cloud.id)).fetch(path))
    return null
  }

  /** What Add a printer offers in one tap: the printers found here that it can open. */
  get foundChoices (): FoundChoice[] {
    return this.choicesFor(this.page.found)
  }

  get newFoundChoices (): FoundChoice[] {
    return this.choicesFor(this.page.found.filter(tile => !alreadyListed(this.listedOnOpen, tile)))
  }

  choicesFor (tiles: PrinterTile[]): FoundChoice[] {
    return tiles
      .filter(t => t.entry.row?.action === 'open' && !!t.entry.host)
      .map(t => t.entry.beside && !t.entry.lan && t.state !== 'here'
        ? { key: t.key, name: t.name, detail: t.label, unconfirmed: true }
        : { key: t.key, name: t.name, detail: t.entry.host ?? t.detail })
  }

  /** The popup's search: the scan, or the nearby list still being read (all there is on the hosted page). */
  get findSearching (): boolean {
    return searchRunning({ scanning: this.searching, cloudChecked: this.nearbyChecked })
  }

  /** KAN-12812: the line is at the foot of the page; the browser's question, and the way back from Block, are to be seen. */
  @Watch('notice')
  onRouteNotice (notice: string | null) {
    if (notice !== LNA_PREPROMPT) return
    this.$nextTick(() => (this.$refs.routeNotice as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' }))
  }

  /** How far a press on Connect over Bluetooth is: the browser's list, or the radio connection and which try of it (KAN-13413). */
  get bluetoothLine (): string {
    return bluetoothProgressText() ?? (this.nearby.choosing ? 'Looking for your Bluetooth printer…' : 'Connecting over Bluetooth…')
  }

  /** What stopped a printer from opening. It stands at the foot of the page, and the press was anywhere on it. */
  get stoppedBy (): string | null {
    return this.nearby.error ?? this.routeProblem?.line ?? this.activationError
  }

  @Watch('stoppedBy')
  onStoppedBy (why: string | null) {
    if (why) this.$nextTick(() => this.$el.querySelector?.('[data-tid="nearby-error"], [data-tid="route-problem"], [data-tid="activation-error"]')?.scrollIntoView?.({ block: 'nearest' }))
  }

  @Watch('instanceDialogOpen')
  onInstanceDialogClosed (open: boolean) {
    if (!open) this.instanceInitialUrl = ''
  }

  openFindFrom (event: Event) {
    this.openFind(event.currentTarget as HTMLElement)
  }

  openFind (trigger?: HTMLElement) {
    this.listedOnOpen = listedPrinters(this.page)
    this.findTrigger = trigger ?? null
    this.findOpen = true
  }

  @Watch('findOpen')
  onFindClosed (open: boolean) {
    if (open) return
    this.listedOnOpen = []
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

  addGroup () {
    const id = `g${Date.now().toString(36)}`
    const groups = cloudState.layout.groups
    this.persistGroups([...groups, { id, name: `Group ${groups.length + 1}`, printers: [] }])
    this.startRename(id)
  }

  startRename (id: string) {
    this.renaming = id
    this.renameDraft = cloudState.layout.groups.find(g => g.id === id)?.name ?? ''
    this.$nextTick(() => {
      const input = (this.$refs.rename as HTMLInputElement[] | undefined)?.[0]
      input?.focus()
      input?.select()
    })
  }

  onRenameInput (event: Event) {
    this.renameDraft = (event.target as HTMLInputElement).value
  }

  finishRename (id: string) {
    if (this.renaming !== id) return
    this.renaming = null
    const name = this.renameDraft.trim()
    if (!name) return
    this.persistGroups(cloudState.layout.groups.map(g => (g.id === id ? { ...g, name } : g)))
  }

  removeGroup (id: string) {
    this.persistGroups(cloudState.layout.groups.filter(g => g.id !== id))
  }

  onDragStart (tile: PrinterTile) {
    this.dragging = tile.entry.cloud?.id ?? null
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
    const id = this.dragging
    this.onDragEnd()
    if (!id || !(g.editable || g.id === 'ungrouped')) return
    this.moveToGroup(id, g.id)
  }

  moveToGroup (id: string, group: string) {
    const groups = cloudState.layout.groups.map(x => ({ ...x, printers: x.printers.filter(p => p !== id) }))
    const target = groups.find(x => x.id === group)
    if (target) target.printers.push(id)
    this.persistGroups(groups)
  }

  // -- keeping saved printers current ----------------------------------------

  @Watch('savedFound', { immediate: true })
  onFound () {
    this.keepSavedCurrent()
  }

  get savedFound () {
    return this.savedNews()
  }
}
</script>

<style lang="scss" src="@/components/printers/printers-ui.scss"></style>

<style lang="scss" scoped>
  // A double tap, on a card's three dots say, does not zoom the page: that would push the bar and a menu's stop aside.
  // Scrolling and zooming with two fingers stay.
  .printers { touch-action: manipulation; }

  .printers {
    display: flex;
    flex-direction: column;
    gap: 24px;
    width: 100%;
    // The page's own container already gives the 24 px side margin of storyboard 2.1.
    padding: 12px 0 40px;
    color: var(--m3d-text);
  }

  // On a low page the row of links takes as little from the printers below it as it can.
  .printers > .print-cards--low { margin: -12px 0 -24px; }

  .printers--holding ::v-deep [data-tid^="printer-tile-"],
  .printers--holding ::v-deep [data-tid="printing-now"],
  .printers--holding ::v-deep [data-tid="found-list"],
  .printers--holding ::v-deep [data-tid="offline-list"],
  .printers--holding ::v-deep [data-tid^="locked-card-"] {
    visibility: hidden;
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

  .printers__now {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }

  @media (max-width: 699px) {
    .printers__now {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .printers__rename {
    min-width: 0;
    padding: 2px 8px;
    border: 0;
    border-radius: 8px;
    outline: 2px solid var(--m3d-accent);
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font: inherit;
    font-size: 20px;
    font-weight: 700;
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

  // Always there, one line high, whatever the search has to say. What has no room is a swipe away.
  .printers__search-line {
    display: flex;
    flex: none;
    align-items: center;
    height: 20px;
    overflow-x: auto;
    white-space: nowrap;
    scrollbar-width: none;

    &::-webkit-scrollbar { display: none; }

    // Three lines on a phone, always: the longest it says fits, and nothing moves when it comes or goes.
    @media (max-width: 599px) {
      align-items: flex-start;
      height: 60px;
      line-height: 20px;
      white-space: normal;

      .printers__looking {
        display: block;
      }
    }
  }

  .printers__looking {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .printers__search-whole {
    color: var(--m3d-accent);
    text-decoration: underline;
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

  .new-group {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    align-self: flex-start;
    padding: 8px 4px;
    color: var(--m3d-text-muted);
    font-size: 14px;
    font-weight: 600;

    &:hover {
      color: var(--m3d-text);
    }
  }
</style>
