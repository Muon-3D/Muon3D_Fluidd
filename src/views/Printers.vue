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
      v-if="homeGrid && !online"
      class="home-note home-note--offline"
      role="status"
    >
      You're offline. Cloud printers will come back when you're online.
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
      v-if="showWelcome && !(homeGrid && !directoryReady)"
      :signed-in="!!account"
      :searching="searching"
      :network="scanNetwork || ''"
      :found="page.found"
      :phone="isMobileViewport"
      :bluetooth-search="bluetoothSearch"
      :bluetooth-off="bluetoothOff"
      :bluetooth-why="bluetoothWhy"
      :blocked-by-page="!!blockedByPage"
      :scanning="scanBusy"
      @scan="onScan"
      @add="onWelcomeAdd"
      @look-nearby="onLookNearby"
      @address="instanceDialogOpen = true"
      @sign-in="accountDialog = true"
    >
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
      <template
        v-if="welcomeOpenable.length"
        #found-list
      >
        <printers-section
          v-if="homeGrid && homeCards"
          title="Other printers on your network"
          :count="welcomeOpenable.length"
          data-tid="found"
        >
          <div :class="`printers__grid printers__grid--${tileVariant}`">
            <home-card
              v-for="tile in welcomeOpenable"
              :key="tile.key"
              v-bind="cardPropsFor(tile)"
              @action="onCardAction(tile, $event)"
            />
          </div>
        </printers-section>
        <printer-bench
          v-else
          bench-id="found"
          kind="door"
          title="Other printers on your network"
          caption="Not on your account. Open one to use it, or add it to your account."
          :tiles="welcomeOpenable"
          :searching="searching"
          data-tid="found"
        >
          <bench-printer
            v-for="tile in welcomeOpenable"
            :key="tile.key"
            :tile="tile"
            :actions="benchActionsByKey[tile.key]"
            found
            :draw-on="drawOn"
            @action="onFoundRow(tile, $event)"
          />
        </printer-bench>
      </template>
    </printers-welcome>

    <template v-else-if="!showWelcome">
      <printers-header
        :summary="summary"
        :search.sync="query"
        :view="view"
        :show-search="page.counts.printers > 1"
        :show-view="!!page.counts.printers"
        :bluetooth-search="bluetoothSearch"
        :bluetooth-off="bluetoothOff"
        :bluetooth-why="bluetoothWhy"
        :scanning="scanBusy"
        @update:view="setView"
        @add="addSheetOpen = true"
        @scan="onScan"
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

      <!-- Printing now leads: a printer shows in one place, so groups say which of theirs print above. -->
      <printers-section
        v-if="printingNow.length && view !== 'bench'"
        title="Printing now"
        :count="printingNow.length"
        :note="nextToFinish || ''"
        data-tid="printing-now"
      >
        <printing-now-card
          v-if="printingNow.length === 1 && !isMobileViewport"
          :tile="printingNow[0]"
          variant="wide"
          :thumbnail="thumbnailFor(printingNow[0])"
          :controllable="!!printingNow[0].entry.active"
          :busy="controlBusy"
          @open="openEntry(printingNow[0].entry)"
          @pause="control(pausePrint)"
          @resume="control(resumePrint)"
          @stop="control(cancelPrint)"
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
            :controllable="!!tile.entry.active"
            :busy="controlBusy"
            @open="openEntry(tile.entry)"
            @pause="control(pausePrint)"
            @resume="control(resumePrint)"
            @stop="control(cancelPrint)"
          />
        </div>
      </printers-section>

      <!-- Your groups, then the printers saved in this browser. -->
      <!-- The Bench (KAN-2257, control-ctx): each group is a bench, the printers drawn standing on it. -->
      <template v-if="view === 'bench'">
        <printer-bench
          v-for="g in shownGroups"
          :key="g.id"
          :bench-id="g.id"
          :kind="g.id === 'shared' ? 'shelf' : 'bench'"
          :title="g.name"
          :tiles="groupTiles[g.id]"
          :over="dropTarget === g.id"
          :data-tid="`group-${g.id}`"
          @dragover.native.prevent="onDragOver(g)"
          @dragleave.native="dropTarget = null"
          @drop.native.prevent="onDrop(g)"
        >
          <template #title>
            <input
              v-if="renaming === g.id"
              ref="rename"
              class="printers__rename"
              :value="renameDraft"
              aria-label="Bench name"
              @input="onRenameInput"
              @keydown.enter="finishRename(g.id)"
              @keydown.esc="renaming = null"
              @blur="finishRename(g.id)"
            >
            <h2
              v-else
              class="printers__bench-name"
            >
              {{ g.name }}
            </h2>
          </template>
          <template #actions>
            <v-menu
              v-if="g.editable"
              left
              offset-y
            >
              <template #activator="{ on, attrs }">
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Bench options"
                  v-bind="attrs"
                  v-on="on"
                >
                  <frame-icon name="more" />
                </button>
              </template>
              <v-list dense>
                <v-list-item @click="startRename(g.id)">
                  <v-list-item-title>Rename</v-list-item-title>
                </v-list-item>
                <v-list-item @click="removeGroup(g.id)">
                  <v-list-item-title class="error--text">
                    Remove bench
                  </v-list-item-title>
                </v-list-item>
              </v-list>
            </v-menu>
          </template>
          <bench-printer
            v-for="tile in groupTiles[g.id]"
            :key="tile.key"
            :tile="tile"
            :actions="benchActionsByKey[tile.key]"
            :draggable="canGroup && !!tile.entry.cloud"
            :draw-on="drawOn"
            @open="openEntry(tile.entry)"
            @action="onBenchAction(tile, $event)"
            @dragstart="onDragStart(tile)"
            @dragend="onDragEnd"
          />
        </printer-bench>
        <div
          v-if="canGroup && !query"
          class="printers__new-bench"
          :class="{ 'printers__new-bench--over': dropTarget === newBench }"
          role="button"
          tabindex="0"
          aria-label="New bench"
          data-tid="new-bench"
          @dragenter.prevent="onDragOverNew"
          @dragover.prevent="onDragOverNew"
          @dragleave="dropTarget = null"
          @drop.prevent="onDropNew"
          @click="addGroup"
          @keydown.enter.prevent="addGroup"
          @keydown.space.prevent="addGroup"
        >
          <svg
            viewBox="0 0 300 40"
            preserveAspectRatio="none"
            aria-hidden="true"
          ><path d="M6 12H294M22 12V38M278 12V38" /></svg>
          <span>+ New bench</span>
          <small>Drop a printer here to start one</small>
        </div>
        <printer-bench
          v-if="foundShown.length"
          bench-id="found"
          kind="door"
          title="Other printers on your network"
          caption="Not on your account. Open one to use it, or add it to your account."
          :tiles="foundShown"
          :searching="searching"
          data-tid="found"
        >
          <template #actions>
            <span
              v-if="searching"
              class="printers__looking"
            >
              <v-progress-circular
                indeterminate
                size="11"
                width="2"
              />
              Looking{{ scanNetwork ? ` on ${scanNetwork}` : '' }}…
            </span>
          </template>
          <bench-printer
            v-for="tile in foundShown"
            :key="tile.key"
            :tile="tile"
            :actions="benchActionsByKey[tile.key]"
            found
            :draw-on="drawOn"
            @action="onFoundRow(tile, $event)"
          />
        </printer-bench>
        <p
          v-if="otherShown.length && mixedContentBlocked"
          class="foreign-warning"
        >
          {{ mixedContentNote }}
        </p>
        <printer-bench
          v-if="otherShown.length"
          bench-id="other"
          kind="shelf"
          title="Other brands"
          icon="printer"
          :tiles="otherShown"
          data-tid="other-printers"
        >
          <bench-printer
            v-for="tile in otherShown"
            :key="tile.key"
            :tile="tile"
            :actions="otherActions"
            :draw-on="drawOn"
            @open="openForeign(tile)"
            @action="onOtherAction(tile, $event)"
          />
        </printer-bench>
        <printer-bench
          v-if="offlineShown.length"
          bench-id="offline"
          kind="shelf"
          icon="printer"
          title="Offline"
          :tiles="offlineShown"
          data-tid="offline"
        >
          <bench-printer
            v-for="tile in offlineShown"
            :key="tile.key"
            :tile="tile"
            :actions="benchActionsByKey[tile.key]"
            :draw-on="drawOn"
            @open="openEntry(tile.entry)"
            @action="onBenchAction(tile, $event)"
          />
        </printer-bench>
      </template>

      <printer-tile-grid
        v-else
        mode="open"
        :page="page"
        :variant="tileVariant"
        :query="query"
        :filter="statusFilter"
        :finishing-keys="statusStrip.finishingKeys"
        :show-ghost="!account && view === 'cards'"
        :found-cards="foundCards"
        :home-grid="homeGrid && !!homeCards"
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
        @action="onAction"
        @found-action="onFoundRow"
        @found-cancel="onFoundCancel"
        @open-foreign="openForeign"
        @forget-foreign="forgetForeignPrinter"
        @offline-action="onOfflineRow"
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

      <!-- Nothing matches: say so, and how to get back, in every view. -->
      <div
        v-if="!deletionPending && (query || statusFilter !== 'all') && !anyShown"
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
          <b v-if="query">No printer matches "{{ query }}"</b>
          <b v-else>No printers match this filter</b>
          <span v-if="query">Search looks at a printer's name, state and group.</span>
          <button
            type="button"
            class="btn btn--sm"
            @click="clearFilters"
          >
            {{ query ? 'Clear search' : 'Show all printers' }}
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

      <!-- The Bench has its own "+ New bench" drop target in place of this. -->
      <button
        v-if="canGroup && view !== 'bench'"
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
      data-tid="nearby-error"
    >
      <p class="note__line">
        {{ nearby.error }}
        <button
          type="button"
          class="note__retry"
          data-tid="nearby-retry"
          @click="onLookNearby"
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
    <add-instance-dialog
      v-if="instanceDialogOpen"
      v-model="instanceDialogOpen"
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
      @finished="rescan"
      @pair="pairNearbyPrinter"
    />
  </div>
</template>

<script lang="ts">
import { visibleInterval } from '@/util/visible-interval'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import PrintersPageMixin from '@/mixins/printers-page'
import BrowserMixin from '@/mixins/browser'
import FilesMixin from '@/mixins/files'
import { cloudPrinterConnection, cloudState, saveLayout } from '@/services/muon-cloud/state'
import { discoverPrinters, discoveryState, lanAddresses, lanFetch, pageIsSecure, refreshCloudNearby, refreshKnownPrinters, refreshLanStatus } from '@/services/muon-cloud/discovery'
import { afterFirstPaint } from '@/services/startup/idle'
import { jobPicture } from '@/services/printers-page/pictures'
import { savedUpdates, type DirectoryEntry } from '@/services/muon-cloud/directory'
import { startNearby, stopNearby } from '@/services/muon-ble/nearby'
import { printerHomePath, foreignSlugForId, activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import { saveSnapshotPrinters, snapshotPrinter } from '@/services/startup/snapshot'
import {
  needsYou,
  type PrinterTile,
  type TileGroup
} from '@/services/printers-page/model'
import {
  buildStatusStrip,
  matchesStatusFilter,
  parseViewQuery,
  stripCandidateTiles,
  viewToQuery,
  type GridFilter,
  type PrintersViewMode,
  type StatusStripModel
} from '@/services/printers-page/grid'
import { shortDuration } from '@/util/short-duration'
import { eventTargetIsContentEditable } from '@/util/event-helpers'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import LinkPrinterDialog from '@/components/muon-cloud/LinkPrinterDialog.vue'
import AccessRequestDialog from '@/components/muon-access/AccessRequestDialog.vue'
import PrintersHeader from '@/components/printers/PrintersHeader.vue'
import PrintersStatusStrip from '@/components/printers/PrintersStatusStrip.vue'
import PrintersSection from '@/components/printers/PrintersSection.vue'
import PrinterBench from '@/components/printers/PrinterBench.vue'
import BenchPrinter, { type BenchAction } from '@/components/printers/BenchPrinter.vue'
import PrintersWelcome from '@/components/printers/PrintersWelcome.vue'
import NearbyEmptyHint from '@/components/printers/NearbyEmptyHint.vue'
import PrinterRouteProblem from '@/components/muon-cloud/PrinterRouteProblem.vue'
import ScanResults from '@/components/printers/ScanResults.vue'
import PrinterTileGrid from '@/components/printers/PrinterTileGrid.vue'
import { controlHomeV3 } from '@/services/flags'
import type { HomeCardAction } from '@/components/printers/HomeCard.vue'
import PrintingNowCard from '@/components/printers/PrintingNowCard.vue'
import type { FoundChoice } from '@/components/common/AddInstanceDialog.vue'
import { loadForeign, connectAll, forget as forgetForeign } from '@/services/foreign-printers/live'

type View = PrintersViewMode

/** An Other brands printer on the Bench: open it, or have this browser forget it. */
const OTHER_ACTIONS: BenchAction[] = [{ id: 'open', label: 'Open' }, { id: 'forget', label: 'Forget' }]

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
    return v === 'list' || v === 'bench' ? v : 'cards'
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
    PrinterBench,
    BenchPrinter,
    HomeCard: () => import('@/components/printers/HomeCard.vue'),
    PrintersWelcome,
    NearbyEmptyHint,
    ScanResults,
    PrinterRouteProblem,
    AddPrinterSheet: () => import('@/components/printers/AddPrinterSheet.vue'),
    PrinterTileGrid,
    PrintingNowCard
  }
})
export default class Printers extends Mixins(PrintersPageMixin, BrowserMixin, FilesMixin) {
  query = ''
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

  /** The Bench's drawings draw themselves on the first arrival only, not on every refresh. */
  drawOn = true
  readonly newBench = 'new-bench'
  readonly otherActions = OTHER_ACTIONS
  addSheetOpen = false
  addSheetMounted = false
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

  created () {
    const queryView = parseViewQuery(this.$route?.query?.view)
    if (queryView) this.view = queryView
    // The drawings draw themselves as the page arrives, then stay drawn.
    window.setTimeout(() => { this.drawOn = false }, 1500)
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
    this.gone = true
    window.clearTimeout(this.skeletonDelay)
    window.clearTimeout(this.foundTimeout)
    window.clearTimeout(this.cloudListTimeout)
    window.removeEventListener('online', this.onNetworkChange)
    window.removeEventListener('offline', this.onNetworkChange)
    this.timer?.()
    this.statusTimer?.()
    window.removeEventListener('keydown', this.onDigit)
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

  /** Opened from here, a printer's own page follows. A card's Start print goes to Jobs itself (openCardEntry). */
  afterOpen () {
    if (this.cardJobsKey) {
      this.cardJobsOpened = this.cardJobsAsk
      return
    }
    this.$router.push(printerHomePath()).catch(() => {})
  }

  /**
   * A card's open. For Start print the printer's Jobs page follows once it is open, unless another card open
   * has been asked for since (a superseded open can still end true, so the latest ask wins).
   */
  async openCardEntry (entry: DirectoryEntry, page?: 'jobs' | 'access') {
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

  pushCardPage (page: 'jobs' | 'access') {
    const home = printerHomePath()
    if (page === 'jobs') {
      this.$router.push(home !== '/' ? `${home}/jobs` : home).catch(() => {})
      return
    }
    const hash = this.$store.getters['server/componentSupport']('muon_access') ? '#access' : '#protection'
    this.$router.push({ path: scopedPath('/settings', activeSlug()), hash }).catch(() => {})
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

  @Watch('homeGrid', { immediate: true })
  async loadHomeCards (enabled: boolean) {
    if (enabled && !this.homeCards) this.homeCards = (await import('@/components/printers/HomeCard.vue')).homeCardActions
  }

  get directoryReady () {
    return cloudState.ready || this.page.counts.printers > 0 || this.page.found.length > 0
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
    const c = this.page.counts
    const parts = [c.printers === 1 ? '1 printer' : `${c.printers} printers`]
    if (c.printing) parts.push(`${c.printing} printing`)
    if (c.ready) parts.push(`${c.ready} ready`)
    if (c.needsYou) parts.push(`${c.needsYou} ${c.needsYou === 1 ? 'needs' : 'need'} you`)
    if (c.offline) parts.push(`${c.offline} offline`)
    if (c.found) parts.push(`${c.found} found on this network`)
    return parts.join(' · ')
  }

  /** Status strip counts and finishing-soon set (V3-SPEC §1.6). */
  get statusStrip (): StatusStripModel {
    const tiles = stripCandidateTiles(this.page.groups, this.page.offline, this.page.other)
    return buildStatusStrip(tiles)
  }

  /** What a search and status strip filter look at. */
  matches (tile: PrinterTile): boolean {
    if (!matchesStatusFilter(tile, this.statusFilter, this.statusStrip.finishingKeys)) return false
    const q = this.query.trim().toLowerCase()
    if (!q) return true
    const words = [tile.name, tile.label, tile.state, tile.detail, tile.groupName ?? '', tile.entry.host ?? '', needsYou(tile.state) ? 'needs you' : '']
    return words.join(' ').toLowerCase().includes(q)
  }

  clearFilters () {
    this.query = ''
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

  /** Nothing saved or linked, signed in or not: the first run (frame 2.11) shows, with what has answered so far. */
  get showWelcome (): boolean {
    const { page } = this
    if (page.welcome) return true
    if (page.counts.printers) return false
    // A found printer that is printing, or one the first run cannot add (it is someone else's, say),
    // keeps the printers page, with its bench of what was found. So does one heard over Bluetooth: its
    // routes (Connect locally, Connect over Bluetooth, Pair over Bluetooth) live in the found list, not in Add.
    return !page.printingNow.length && page.found.every(t => !t.entry.nearby && (t.entry.row?.action === 'open' || t.entry.row?.action === 'set-up'))
  }

  /** What the first run lists in the standard found list: the finds that open as they are, with their real state. */
  get welcomeOpenable (): PrinterTile[] {
    return this.page.found.filter(t => t.entry.row?.action === 'open')
  }

  /** Printing and paused printers lead the page, and stay in their groups too, with their menu and drag. */
  get printingNow (): PrinterTile[] {
    return this.page.printingNow.filter(t => this.matches(t))
  }

  /** Without printers to search among, search is gone: a query left in it would hide everything. */
  @Watch('page.counts.printers')
  onPrinterCount (count: number) {
    if (count <= 1) this.query = ''
  }

  /** "next to finish: Walnut in 3m". */
  get nextToFinish (): string | null {
    const timed = this.printingNow.filter(t => t.state === 'printing' && t.job?.secondsLeft)
    if (timed.length < 2) return null
    const next = timed.reduce((a, b) => (a.job!.secondsLeft! <= b.job!.secondsLeft! ? a : b))
    return `next to finish: ${next.name} in ${shortDuration(next.job!.secondsLeft!)}`
  }

  /** A group's printers matching the search. */
  filtered (tiles: PrinterTile[]): PrinterTile[] {
    return tiles.filter(t => this.matches(t))
  }

  /** Each group's printers matching the search, worked out once per change rather than on every render. */
  get groupTiles (): Record<string, PrinterTile[]> {
    const tiles: Record<string, PrinterTile[]> = {}
    for (const g of this.page.groups) tiles[g.id] = this.filtered(g.tiles)
    return tiles
  }

  get shownGroups (): TileGroup[] {
    return this.page.groups.filter(g => {
      if (this.groupTiles[g.id].length) return true
      if (this.query || this.statusFilter !== 'all') return false
      // Yours stay (to rename, remove or drop into); "Not in a group" only while dragging.
      return g.editable || (g.id === 'ungrouped' && !!this.dragging)
    })
  }

  get foundShown (): PrinterTile[] {
    return this.page.found.filter(t => this.matches(t))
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
    return !!(this.printingNow.length || this.shownGroups.length || this.foundShown.length || this.otherShown.length || this.offlineShown.length)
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
    return this.page.found
      .filter(t => t.entry.row?.action === 'open' && !!t.entry.host)
      .map(t => ({ key: t.key, name: t.name, detail: t.entry.host ?? t.detail }))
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

  // -- the Bench --------------------------------------------------------------

  /**
   * Each printer's hover actions, by tile key: worked out once per change, not
   * on every render, for the benches, Offline and (as its one thing to do) Found.
   */
  get benchActionsByKey (): Record<string, BenchAction[]> {
    const actions: Record<string, BenchAction[]> = {}
    for (const g of this.page.groups) for (const t of g.tiles) actions[t.key] = this.benchActions(t)
    for (const t of this.page.offline) actions[t.key] = this.benchActions(t)
    for (const t of this.page.found) actions[t.key] = this.foundBenchActions(t)
    return actions
  }

  /**
   * On hover: Open, and what the printer most likely wants next, where Control can do it.
   * An offline printer also has what its Grid tile has: Remove, and Retry Bluetooth.
   */
  benchActions (tile: PrinterTile): BenchAction[] {
    const actions: BenchAction[] = [{ id: 'open', label: 'Open' }]
    if (tile.entry.active && tile.state === 'printing') actions.push({ id: 'pause', label: 'Pause', disabled: this.controlBusy })
    else if (tile.entry.active && tile.state === 'paused') actions.push({ id: 'resume', label: 'Resume', disabled: this.controlBusy })
    if (tile.state === 'offline') {
      for (const a of this.actionsFor(tile.entry)) {
        if (a.id === 'remove' || a.id === 'retry-bluetooth') actions.push({ id: a.id, label: a.label, disabled: a.disabled })
      }
    }
    return actions
  }

  onBenchAction (tile: PrinterTile, id: string) {
    if (id === 'open') return this.openEntry(tile.entry)
    if (id === 'pause') return this.control(this.pausePrint)
    if (id === 'resume') return this.control(this.resumePrint)
    return this.onAction(tile.entry, id)
  }

  onOtherAction (tile: PrinterTile, id: string) {
    return id === 'forget' ? this.forgetForeignPrinter(tile) : this.openForeign(tile)
  }

  foundBenchActions (tile: PrinterTile): BenchAction[] {
    const e = tile.entry
    if (e.row?.action === 'set-up') return [{ id: 'set-up', label: 'Set up' }]
    const actions = this.foundActions(e)
    const primary = actions.find(a => a.id === 'ask') ?? actions.find(a => a.id === 'link') ?? actions.find(a => a.id === 'connect')
    const routes = actions.filter(a => a.id === 'connect-local' || a.id === 'connect-bluetooth')
    // I-879 (b): a found printer that can be linked says Link, not Add.
    const label = primary?.id === 'ask' ? 'Ask its owner' : primary?.id === 'link' ? 'Link' : 'Add'
    return primary ? [{ ...primary, label }, ...routes] : routes
  }

  onDragOverNew () {
    if (this.dragging) this.dropTarget = this.newBench
  }

  /** Dropped on "New bench": a new bench with this printer on it, named for renaming. */
  onDropNew () {
    const id = this.dragging
    this.onDragEnd()
    if (!id) return
    const groupId = `g${Date.now().toString(36)}`
    const groups = cloudState.layout.groups.map(x => ({ ...x, printers: x.printers.filter(p => p !== id) }))
    this.persistGroups([...groups, { id: groupId, name: `Bench ${groups.length + 1}`, printers: [id] }])
    this.startRename(groupId)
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
    padding: 12px 24px 40px;
    color: var(--m3d-text);
  }

  .printers--phone {
    gap: 20px;
    padding: 4px 12px 24px;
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

  .printers__bench-name {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
  }

  // "New bench": a faint dashed bench with no box, which takes a dropped printer.
  .printers__new-bench {
    display: grid;
    justify-items: center;
    gap: 2px;
    margin-bottom: 14px;
    padding: 12px 20px 14px;
    color: var(--m3d-text-muted);
    cursor: copy;
    transition:
      color var(--m3d-motion-base) var(--m3d-ease-standard),
      transform var(--m3d-spring-snappy-duration) var(--m3d-spring-snappy);

    svg {
      width: 100%;
      height: 40px;
      fill: none;
      stroke: var(--m3d-border);
      stroke-width: 2;
      stroke-dasharray: 7 6;
      stroke-linecap: round;
      transition: stroke var(--m3d-motion-base) var(--m3d-ease-standard);

      path { vector-effect: non-scaling-stroke; }
    }

    span {
      margin-top: -34px;
      padding: 4px 12px;
      border-radius: 999px;
      background: var(--m3d-bg);
      font-size: 13px;
      font-weight: 600;
    }

    small {
      color: var(--m3d-text-subtle);
      font-size: 11.5px;
    }

    &:hover,
    &.printers__new-bench--over {
      color: var(--m3d-accent);

      svg { stroke: var(--m3d-accent); }
    }

    &.printers__new-bench--over { transform: scale(1.01); }

    // Only the bench itself takes the drag: moving over its words or line
    // would fire a dragleave and drop the highlight.
    > * { pointer-events: none; }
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
