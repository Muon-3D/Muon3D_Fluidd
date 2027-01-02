<template>
  <v-app v-if="!routerReady || blankedForLanguage" />
  <v-app
    v-else
    class="fluidd muon-shell"
    :class="{
      'no-pointer-events': dragState,
      'muon-shell--banner': showBanner,
      'muon-shell--cards-over-band': cardsOverBand,
      'muon-shell--camera': coveredByCamera,
      'muon-shell--tabbed': showTabBar,
      'muon-shell--rail': showRail
    }"
    :style="showRail ? { '--muon-rail-width': `${railWidth}px` } : undefined"
  >
    <app-rail
      v-if="showRail"
      :inert="coveredByCamera ? '' : undefined"
    />

    <app-bar
      v-if="!managedConsoleRoute"
      :hide-stop="hideHeaderStop"
    />

    <flash-message
      v-if="!managedConsoleRoute && flashMessageState"
      v-model="flashMessageState.open"
      :text="flashMessageState.text"
      :type="flashMessageState.type"
      :timeout="flashMessageState.timeout"
      :action="flashMessageState.action"
    />

    <stop-notice />

    <app-tab-bar
      v-if="showTabBar"
      :inert="coveredByCamera ? '' : undefined"
    />

    <v-main
      class="muon-main"
      :style="customBackgroundImageStyle"
    >
      <control-banner
        v-if="showBanner"
        :style="{ '--muon-banner-overlap': 'var(--muon-bar-height)' }"
      />
      <setup-line v-if="!managedConsoleRoute" />
      <!-- <pre>authenticated {{ authenticated }}, socketConnected {{ socketConnected }}, apiConnected {{ apiConnected }}</pre> -->
      <v-container
        fluid
        :class="{
          'fill-height': $route.meta?.fillHeight ?? false,
          'constrained-width pa-2 pa-sm-4': !fullPage,
          'muon-content--full': fullPage,
          [['single', 'double', 'triple', 'quad'][columnCount - 1]]: true
        }"
        class="muon-content"
      >
        <deletion-banner v-if="deletionPending" />
        <app-page-title
          v-if="showPageHeader"
          :inert="coveredByCamera ? '' : undefined"
          :class="{ 'muon-stale': connection.stale }"
        />

        <div class="connection-lines">
          <connection-banner
            v-if="connection.banner"
            :kind="connection.banner"
          />
          <recovery-banner />
          <bluetooth-fallback-banner />
        </div>

        <upload-progress />

        <secure-address-banner />

        <cert-expired-banner />

        <link-offer-banner />

        <update-banner v-if="showUpdateBanner" />

        <v-alert
          v-if="afterPrintWaitText"
          type="warning"
          dense
          tile
          class="mb-0"
          data-tid="after-print-knob"
        >
          {{ afterPrintWaitText }}
        </v-alert>

        <deletion-notice v-if="deletionCloudView" />

        <printer-opening
          v-else-if="otherPrinterRoute"
          :slug="$route.params.printer"
          @loading="openingLoading = $event"
          @same-printer="samePrinter"
        />

        <router-view
          v-else-if="connection.page"
          :class="{ 'muon-stale': connection.stale }"
          :aria-busy="connection.stale ? 'true' : undefined"
          :inert="connection.stale ? '' : undefined"
        />

        <register-service-worker />
      </v-container>

      <updating-screen
        v-if="connection.screen === 'updating' || connection.screen === 'updating-late'"
        :offline-state="connection.screen"
        :printer-name="displayName"
      />
      <connecting-screen
        v-else-if="connection.screen"
        :state="connection.screen"
        @loading="connectingLoading = $event"
      />

      <template v-if="!managedConsoleRoute">
        <late-keyboard-shortcuts />
        <late-command-bar />
      </template>
      <template v-if="!managedConsoleRoute && !foreignPrinterRoute">
        <file-system-download-dialog />
        <updating-dialog />
        <spool-selection-dialog
          v-if="spoolDialogAsked"
          @input="spoolDialogNotLoaded"
        />
        <action-command-prompt-dialog />
        <job-ready-dialog />
        <setup-parts-dialog />
        <home-command />

        <bluetooth-pair-dialog />
        <approval-wait-host />
        <share-host />
      </template>
    </v-main>

    <!-- Not under a full page (Slice): the app reaches the bottom edge; every other page keeps the licences. -->
    <app-footer
      v-if="!managedConsoleRoute && !foreignPrinterRoute && !fullPage"
      :inert="coveredByCamera ? '' : undefined"
    />

    <app-drag-overlay
      v-if="!managedConsoleRoute"
      v-model="dragState"
      :message="$t('app.file_system.overlay.drag_files_folders_upload')"
      icon="$fileUpload"
    />
  </v-app>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import { progressFavicon } from '@/util/progress-favicon'
import { EventBus, givesWay } from '@/eventBus'
import StateMixin from '@/mixins/state'
import FilesMixin from '@/mixins/files'
import BrowserMixin from '@/mixins/browser'
import type { LinkPropertyHref, MetaPropertyName } from 'vue-meta'
import type { FlashMessage } from '@/types'
import { getFilesFromDataTransfer, hasFilesInDataTransfer } from './util/file-system-entry'
import type { ThemeConfig } from '@/store/config/types'
import HomeCommand from './components/control/HomeCommand'
import FileSystemDownloadDialog from '@/components/widgets/filesystem/FileSystemDownloadDialog.vue'
import ActionCommandPromptDialog from './components/common/ActionCommandPromptDialog.vue'
import { calledFor, opened, part } from './components/layout/late'
import { eventTargetIsContentEditable, keyboardEventToKeyboardShortcut } from './util/event-helpers'
import { isManagedConsolePath } from '@/router/managedPath'
import { notOpenYet, pageWaitsFor } from '@/router/printerSlugSource'
import { waitingPageName } from '@/services/printer-pages/page-name'
import {
  activeSlug,
  openPrinterAt,
  resolveSlug,
  foreignRecordForSlug,
  isActiveSlug,
  isForeignSlug,
  isPrintersOwnPage,
  printerHomePath,
  printerPageNeedsLogin,
  samePageFor,
  stepPrinter
} from '@/services/printer-pages'
import { isManagedApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import PrinterOpening from './components/muon-cloud/PrinterOpening.vue'
import ConnectionBanner from './components/layout/ConnectionBanner.vue'
import RecoveryBanner from './components/layout/RecoveryBanner.vue'
import { recoveryController } from '@/services/recovery/controller'
import { hostPower } from '@/services/system/restart'
import UploadProgress from './components/jobs/UploadProgress.vue'
import ConnectingScreen from './components/layout/ConnectingScreen.vue'
import UpdatingScreen from './components/updates/UpdatingScreen.vue'
import UpdateBanner from './components/updates/UpdateBanner.vue'
import { resetGates } from '@/services/gates/state'
import { resetDevMode } from '@/services/dev-mode/state'
import { refusedHere } from '@/services/wifi/panel-only'
import { settingsPrinter } from '@/services/settings/printer'
import { installStarted, printerLost, updateWatch, watchUpdates } from '@/services/updates/watch'
import { updateHttp } from '@/services/updates/route'
import { afterPrint, afterPrintDue, cancelAfterPrint, loadAfterPrint, markAfterPrintAsk, noteAfterPrint, printerAtWork, otaComponent, heatOf, type QueuedInstall } from '@/services/updates/after-print'
import { afterPrintWait, createAfterPrintRunner } from '@/services/updates/after-print-run'
import { onlyWhileOpen, openConnectionKey } from '@/services/updates/watched-printer'
import { SocketActions } from '@/api/socketActions'
import { bannerVisible, offlineScreen, type AuxUpdateStatus } from '@/services/updates/model'
import { printerNameParts, shownPrinterName } from '@/util/printer-name'
import { cameraPage } from '@/services/camera/page-state'
import { beingOpened } from '@/services/connection/being-opened'
import { watchLoadingPage } from '@/services/control/loading-page'
import { takeSetupPage } from '@/services/muon-setup/page-from-setup'
import { connectionView, type ConnectionView } from '@/services/connection/view'
import { cloudState } from '@/services/muon-cloud/state'
import { cloudControlBlocked } from '@/components/printers/home-card-menu'
import { accountAppearance } from '@/services/settings/account-appearance'
import { accountQuickKey } from '@/services/console/settings'
import { bluetoothCarrying } from '@/services/muon-ble/link'
import { activationState, activateCloudPrinter, webTransportReopen } from '@/services/muon-cloud/activate'
import { onNetworkBack } from '@/services/connection/network'
import { openInFlight } from '@/services/muon-cloud/route-choice'
import { consolePresence } from '@/services/muon-cloud/presence'
import FrameMixin from '@/mixins/frame'
import { ACCOUNT_KEY, ALL_PRINTERS_KEY, PAGE_KEYS, pageLabel, sectionForKey } from '@/router/printerSections'
import { pageOfRoute, scopedPath } from '@/router/printerPagePaths'
import { GoKeys } from '@/util/go-keys'
import { isGcodeFile, isModelFile } from '@/services/jobs/model'
import { loaderCanGo, rememberTheme, removeLoader, startupState } from '@/services/startup/loader'
import { controlHomeV3, firstPaintEnabled } from '@/services/flags'
import { firstPaintState, reportStartup } from '@/services/startup/first-paint/state'
import { ENTRY_MARK, type StartupFacts } from '@/services/startup/first-paint/progress'
import { saveSnapshotStatus } from '@/services/startup/snapshot'
import { deletionState, deletionBlocksView } from '@/services/muon-cloud/deletion'
import ControlBanner from '@/components/layout/ControlBanner.vue'
import StopNotice from '@/components/layout/StopNotice.vue'
import { isPrinterPage, isSetupPage, setupStopForKey, withWindowsWays } from '@/services/muon-setup/stop-key'
import SetupLine from '@/components/muon-setup/SetupLine.vue'
import { klipperShutdowns, openPrinter, sendStop, stopState, useStopRoutes } from '@/services/control/emergency-stop'
import { onStopPressed } from '@/services/print-start/interrupt'
import { stopRoutes } from '@/services/control/stop-ways'

useStopRoutes(stopRoutes)

/** The keys that open the command bar and the sheet of shortcuts, while those are still on their way (late.ts). */
const keysOn = (store: { state: any }): boolean => store.state.config.uiSettings.general.enableKeyboardShortcuts
const commandBarKey = (event: KeyboardEvent, store: { state: any }) =>
  keysOn(store) && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k' ? 'command-bar' : null
const shortcutsKey = (event: KeyboardEvent, store: { state: any }) =>
  keysOn(store) && ['?', 'Shift+?'].includes(keyboardEventToKeyboardShortcut(event)) && !eventTargetIsContentEditable(event) ? 'keyboard-shortcuts' : null

@Component<App>({
  metaInfo () {
    return {
      // Let the slicer own its file title. Other standalone pages can
      // supply a translated title and still share the product prefix.
      ...(this.sliceRoute ? {} : { title: this.pageTitle, titleTemplate: 'Control · %s' }),
      link: this.pageIcon,
      meta: this.pageMeta
    }
  },
  components: {
    // A part of components/common, layout or ui that comes later needs a name of its own here (Late...): under its file's
    // name the build's auto-import takes over and puts it into this file after all. The three banners below are in it for
    // that reason, and stay: they are about the connection (late-parts.spec.ts).
    DeletionBanner: () => import('@/components/account/DeletionBanner.vue'),
    BluetoothFallbackBanner: () => import('@/components/layout/BluetoothFallbackBanner.vue'),
    SecureAddressBanner: () => import('@/components/layout/SecureAddressBanner.vue'),
    CertExpiredBanner: () => import('@/components/connection/CertExpiredBanner.vue'),
    LinkOfferBanner: () => import('@/components/layout/LinkOfferBanner.vue'),
    DeletionNotice: () => import('@/components/account/DeletionNotice.vue'),
    ConnectionBanner,
    ControlBanner,
    StopNotice,
    SetupLine,
    RecoveryBanner,
    UploadProgress,
    ConnectingScreen,
    UpdatingScreen,
    UpdateBanner,
    PrinterOpening,
    BluetoothPairDialog: () => import('@/components/muon-ble/BluetoothPairDialog.vue'),
    ApprovalWaitHost: () => import('@/components/muon-cloud/ApprovalWaitHost.vue'),
    ShareHost: () => import('@/components/share/ShareHost.vue'),
    JobReadyDialog: calledFor(part('JobReadyDialog'), ['job-ready', 'model-dropped']),
    SetupPartsDialog: () => import('@/components/setup/SetupPartsDialog.vue'),
    HomeCommand,
    SpoolSelectionDialog: opened(() => import('@/components/widgets/spoolman/SpoolSelectionDialog.vue')),
    FileSystemDownloadDialog,
    // The printer's own questions, a fan fault among them: never late (KAN-13865).
    ActionCommandPromptDialog,
    LateCommandBar: calledFor(part('CommandBar'), ['command-bar'], { key: commandBarKey, keys: true }),
    LateKeyboardShortcuts: calledFor(part('KeyboardShortcutsDialog'), ['keyboard-shortcuts'], { key: shortcutsKey, keys: true })
  }
})
export default class App extends Mixins(StateMixin, FrameMixin, FilesMixin, BrowserMixin) {
  get coveredByCamera () {
    return cameraPage.full && this.$route.name === 'Camera'
  }

  get deletionPending (): boolean {
    return deletionState.deleteAfter !== null
  }

  get deletionCloudView (): boolean {
    return this.deletionPending && deletionBlocksView(this.$route.name)
  }

  /** The spool picker, with its table and its code reader, comes when it is first opened; then it stays. */
  spoolDialogAsked = false

  @Watch('$store.state.spoolman.dialog.show', { immediate: true })
  onSpoolDialog (show?: boolean) {
    if (show) this.spoolDialogAsked = true
  }

  /** Its file could not be fetched, or was not waited for: the next one to open it asks again. */
  spoolDialogNotLoaded () {
    this.spoolDialogAsked = false
    this.$store.commit('spoolman/setDialogState', { ...this.$store.state.spoolman.dialog, show: false })
  }

  dragState = false
  customBackgroundImageStyle: Record<string, string> = {}
  goKeys = new GoKeys()

  flashMessageState: FlashMessage = {
    open: false,
    text: undefined,
    type: undefined
  }

  // Until the first navigation resolves, $route is still /. A lazy route such
  // as /setup would otherwise mount the whole shell for a moment, and the
  // printer switcher in it starts a network search the setup page must never
  // make (it may reach only the printer).
  routerReady = false
  /** When App mounted, for the loader's 6 s hold on the connecting screen. */
  mountedAt = 0
  /** Those 6 s are up. Kept here as the clock is watched by nothing: the remembered `loaderReady` would stand (KAN-14243). */
  loaderHoldOver = false

  openingLoading = true
  connectingLoading = true
  hideHeaderStop = true
  samePrinter: (slug: string) => void = () => {}

  created () {
    const setup = takeSetupPage()
    const fromSetup = setup === window.location.origin
      ? (isPrintersOwnPage(this.$store.state.config.apiUrl) ? activeSlug() : null)
      : setup
    this.samePrinter = watchLoadingPage(() => {
      if (!this.routerReady || this.blankedForLanguage || this.managedConsoleRoute || !this.printerFrame || this.foreignPrinterRoute) return null
      const loading = this.otherPrinterRoute
        ? !this.deletionCloudView && this.openingLoading
        : this.connection.screen === 'connecting' && this.connectingLoading
      return { slug: this.$route.params.printer, loading: loading && stopState.phase === 'idle' }
    }, hidden => { this.hideHeaderStop = hidden }, fromSetup)

    const ready = () => { this.routerReady = true }
    this.$router.onReady(ready, ready)
  }

  /**
   * Whether the index.html loader can go (KAN-525): the first route resolved,
   * and a loader showing the cached last state doesn't wait on the connecting
   * screen past 6 s.
   */
  get loaderReady (): boolean {
    return loaderCanGo({
      routerReady: this.routerReady,
      screen: this.connection.screen,
      cachedShown: startupState.cachedShown,
      msSinceMount: this.loaderHoldOver ? Infinity : performance.now() - this.mountedAt
    }) && !firstPaintState.holding
  }

  /**
   * What start-up has really reached, for first paint's rim (KAN-5929). Only
   * with the flag on: off, it is null and nothing watches it.
   */
  get startupFacts (): StartupFacts | null {
    if (!firstPaintEnabled()) return null
    const info = this.$store.getters['server/getInfo'] as { klippy_state?: string, klippy_connected?: boolean }
    return {
      loaderMark: ENTRY_MARK,
      routerReady: this.routerReady,
      screen: this.connection.screen,
      socketOpen: this.socketConnected,
      klippyState: info.klippy_state ?? '',
      klippyConnected: !!info.klippy_connected,
      socketReady: !!this.$store.state.socket.ready
    }
  }

  @Watch('startupFacts', { immediate: true })
  onStartupFacts (facts: StartupFacts | null) {
    if (facts) reportStartup(facts)
  }

  @Watch('loaderReady')
  onLoaderReady (ready: boolean) {
    if (ready) this.dismissLoader()
  }

  dismissLoader () {
    this.$nextTick(() => requestAnimationFrame(() => { removeLoader() }))
  }

  /** The theme the next load's loader paints in (index.html reads muon3d.theme). */
  @Watch('theme.isDark', { immediate: true })
  onThemeDark (isDark: boolean) {
    rememberTheme(isDark)
  }

  /** Whose Look and Ask before apply: the signed-in account's, else anyone's here. */
  get personalKey (): string | null {
    return accountQuickKey(cloudState)
  }

  @Watch('personalKey', { immediate: true })
  onPersonalKey (key: string | null) {
    accountAppearance.switchTo(key ? cloudState.account?.id ?? null : null, () => this.$store.dispatch('config/applyAppearance'))
    this.$store.dispatch('config/applyPersonal', key)
  }

  get theme (): ThemeConfig {
    return this.$store.state.config.uiSettings.theme as ThemeConfig
  }

  get primaryColor (): string {
    return this.$vuetify.theme.currentTheme.primary?.toString() ?? ''
  }

  get primaryOffsetColor (): string {
    return this.$vuetify.theme.currentTheme['primary-offset']?.toString() ?? ''
  }

  // Our app is in a loading state when the socket isn't quite ready, or
  // our translations are loading.
  get updating () {
    return this.$store.state.version.busy
  }

  /**
   * A page for a printer Fluidd isn't on (yet): it shows that printer opening,
   * never the last printer's page under this printer's address.
   */
  get otherPrinterRoute (): boolean {
    const slug = this.$route.params.printer
    return !!slug && !this.printerIndependentRoute && !isForeignSlug(slug) && !isActiveSlug(slug)
  }

  get foreignPrinterRoute (): boolean {
    return isForeignSlug(this.$route.params.printer)
  }

  /** This page is one printer's, and that printer is the one the connection belongs to. */
  get connectedPrinterPage (): boolean {
    return this.printerFrame && isActiveSlug(this.$route.params.printer)
  }

  get printerIndependentRoute (): boolean {
    return this.$route.meta?.printerIndependent === true
  }

  /** A printer opened by its address asks for its own login once it is on (printerPageNeedsLogin). */
  get needsLogin (): boolean {
    return printerPageNeedsLogin({
      apiConnected: this.apiConnected,
      authenticated: this.authenticated,
      managed: this.cloudPrinter,
      routePrinter: this.$route.params.printer,
      routeName: this.$route.name,
      printerIndependent: this.printerIndependentRoute
    })
  }

  @Watch('needsLogin')
  onNeedsLogin (needs: boolean) {
    if (needs) this.$router.replace('/login').catch(() => {})
  }

  /** The printer is reached through Muon3D, so it never has Moonraker's login. */
  get cloudPrinter (): boolean {
    return isManagedApiUrl(this.$store.state.config.apiUrl)
  }

  /**
   * The login page with nothing to sign in to: a cloud printer, or a
   * printer that turned out to let this browser in. Its own guard checks
   * only on the way in, so a page that went to /login while a printer was
   * opening stayed there after the printer answered.
   */
  get loginNotWanted (): boolean {
    return this.$route.name === 'Login' && (this.cloudPrinter || (this.authenticated && this.socketConnected))
  }

  @Watch('loginNotWanted')
  onLoginNotWanted (leave: boolean) {
    if (leave) this.$router.replace(printerHomePath()).catch(() => {})
  }

  /** The printer has said nothing for a few seconds; the page stays up while Fluidd waits. */
  get socketStalled (): boolean {
    return this.$store.state.socket.stalled && this.$store.state.socket.open
  }

  /** Fluidd has reached the printer it is on since it was chosen, so a drop keeps the page. */
  wasConnected = false

  @Watch('socketConnected', { immediate: true })
  onSocketConnected (connected: boolean) {
    if (connected) this.wasConnected = true
    // The printer's own update: watched while connected, and a drop mid-install is remembered.
    if (connected && this.printerFrame) {
      this.watchPrinterUpdates()
    } else if (!connected && this.wasConnected) {
      this.afterPrintRunner.stop()
      // What the printer does while out of sight is unknown, also when the print's end was not seen yet: it asks.
      if (afterPrint.queued) markAfterPrintAsk(afterPrint.queued)
      // Only the watched printer's own drop says anything about its install (KAN-13070).
      if (this.watchedIsOpen()) printerLost()
    }
  }

  /** A load straight onto a printer's page can connect before the route has its printer. */
  @Watch('printerFrame')
  onPrinterFrame (frame: boolean) {
    if (frame && this.socketConnected) this.watchPrinterUpdates()
  }

  watchPrinterUpdates () {
    this.watchedConnection = this.openConnection
    watchUpdates(activeSlug() ?? String(this.$store.state.config.apiUrl ?? ''), url => this.updates.get(url, { validateStatus: () => true }))
  }

  /**
   * The printer's update routes, by whichever way this page reaches it. Built on watchedHttp, not on the page's client:
   * each call is checked against the printer that is really connected before it is sent (KAN-13153), over Bluetooth and
   * Muon3D as over a plain address.
   */
  get updates () {
    return updateHttp(this.watchedHttp, this.$store.state.config.apiUrl, this.displayName)
  }

  /** The connection the update watch was started on. The watch moves only on a printer's own page, the connection anywhere (KAN-13153). */
  watchedConnection = ''

  get openConnection (): string {
    return openConnectionKey(this.$store.state.config.apiUrl)
  }

  /** Whether the printer whose updates are watched is the one connected now. */
  watchedIsOpen (): boolean {
    return !!this.watchedConnection && this.watchedConnection === this.openConnection
  }

  /** Fluidd's own HTTP client, for the watched printer only: with another printer connected, nothing is sent. */
  watchedHttp = onlyWhileOpen(() => this.$httpClient, () => this.watchedIsOpen())

  /** "Install after this print": what it waits on. */
  get afterPrintKey (): string {
    return [updateWatch.printer, this.printerState, updateWatch.status?.target_version ?? '', afterPrint.printer, afterPrint.queued?.at ?? '', this.heatersHot, this.printJob, this.idleState, this.heatersOn, this.klippyConnected, this.openConnection].join('|')
  }

  /** A heater is on or still too hot to leave to a restart, or the printer doesn't say: not cold is not installed on. */
  get heatersHot (): boolean {
    return heatOf(this.$store.state.printer?.printer) !== 'cold'
  }

  get heatUnknown (): boolean {
    return heatOf(this.$store.state.printer?.printer) === 'unknown'
  }

  /** Takes the stop's listener off again. */
  stopPressOff: (() => void) | null = null

  /**
   * Every press on the emergency stop, however it ends, also ends an install that is waiting for the knob: a later press
   * on the knob installs nothing. Not a watcher on the stop's state, which misses a press that fails at once.
   */
  endInstallOnStop () {
    this.stopPressOff = onStopPressed(() => this.afterPrintRunner.stop())
  }

  /** print_stats' own word for the job: getPrinterState does not carry "complete" or "error". */
  get printJob (): string {
    return this.$store.state.printer?.printer?.print_stats?.state ?? ''
  }

  get printJobFile (): string {
    return this.$store.state.printer?.printer?.print_stats?.filename ?? ''
  }

  /** idle_timeout's state: "Printing" while Klipper runs anything, a print or not. */
  get idleState (): string {
    return this.$store.state.printer?.printer?.idle_timeout?.state ?? ''
  }

  get heatersOn (): boolean {
    const heaters = (this.$store.getters['printer/getHeaters'] as Array<{ target?: number }>) || []
    return heaters.some(h => (h.target ?? 0) > 0)
  }

  asking = false

  /** Pending "can't see the printer" question: at page load its state has not arrived yet. */
  unseenTimer: number | null = null

  /** Closes the open question without an answer, and says why. */
  closeAsk: ((why?: string) => void) | null = null

  get takenElsewhere (): number {
    return afterPrint.takenElsewhere
  }

  /** Its Install would do nothing now: the question goes, with a word. */
  @Watch('takenElsewhere')
  onTakenElsewhere () {
    this.closeAsk?.('This update was dealt with in another tab, so nothing was sent from here.')
  }

  @Watch('afterPrintKey')
  onAfterPrint () {
    if (!updateWatch.printer || !updateWatch.answered) return
    // Another printer is connected: its print, its version and its address say nothing of the one this waits for. The queue is kept.
    if (!this.watchedIsOpen()) return
    const queued = loadAfterPrint(updateWatch.printer)
    if (!queued) return
    const job = this.printJob
    if (this.klippyConnected) noteAfterPrint(queued, { job, idle: this.idleState, heating: this.heatersOn }, Date.now())
    // The printer started something under the open question: it is asked again after it.
    if (this.closeAsk && this.klippyConnected && printerAtWork(this.printerState, job, this.idleState)) {
      markAfterPrintAsk(queued)
      this.closeAsk()
      return
    }
    const due = afterPrintDue(queued, this.printerState, updateWatch.status, Date.now(), { hot: this.heatersHot, job, file: this.printJobFile, idle: this.idleState })
    if (due === 'drop') cancelAfterPrint()
    if (!this.socketConnected || due === 'drop') return
    if (!this.klippyConnected) {
      // Nothing says whether it is busy, so only the person can.
      if (updateWatch.status && this.unseenTimer === null) {
        this.unseenTimer = window.setTimeout(() => {
          this.unseenTimer = null
          if (this.klippyConnected || !this.socketConnected || !this.watchedIsOpen() || afterPrint.queued !== queued) return
          this.askAfterPrint(queued, true).catch(() => undefined)
        }, 5000)
      }
      return
    }
    if (due === 'ask') this.askAfterPrint(queued).catch(() => undefined)
    if (due !== 'install') return
    cancelAfterPrint()
    this.afterPrintRunner.run(queued).catch(() => undefined)
  }

  /** Anything but "that print finished" is only sent if the person says so. No default, no timer. */
  async askAfterPrint (queued: QueuedInstall, unseen = false) {
    if (this.asking) return
    this.asking = true
    const key = this.openConnection
    const name = this.displayName
    let closed = ''
    const version = updateWatch.status?.target_version
    const say = (text: string) => { EventBus.bus.$emit('flashMessage', { text, type: 'warning', open: true, timeout: 15000 }) }
    const question = unseen
      // The same words as before "Restart now to update": the person's yes counts (KAN-13065).
      ? 'I can\'t see whether the printer is busy. Control can\'t read its temperature right now. The printer may still be hot. Restart anyway? "Don\'t install" or closing this removes the queued update.'
      : `${version === queued.to ? '' : `The version on offer is now ${version}. `}You asked for it to install after a print. "Don't install" or closing this removes it from the queue; you can still install it from Software.`
    const shutdowns = klipperShutdowns()
    try {
      const yes = await this.$confirm(question, {
        title: `Install the update on ${name} now?`,
        buttonTrueText: 'Install',
        buttonFalseText: "Don't install",
        safeFirst: true,
        dismiss: close => { this.closeAsk = (why = 'The printer is busy, so nothing was sent. You\'ll be asked again after it.') => { closed = why; close() } }
      })
      this.closeAsk = null
      if (closed) {
        say(closed)
        return
      }
      if (afterPrint.queued !== queued) return
      if (!yes) {
        cancelAfterPrint()
        return
      }
      // The answer is only for the printer that was asked about: a shortcut or Back may have opened another meanwhile.
      if (this.openConnection !== key || !this.watchedIsOpen()) {
        EventBus.bus.$emit('flashMessage', { text: `Not sent: another printer was opened. Start the update on ${name} from Software.`, type: 'warning', open: true, timeout: 15000 })
        return
      }
      // Klipper stopped under the question: that yes was given before it, and it is asked again later.
      if (shutdowns !== klipperShutdowns()) {
        markAfterPrintAsk(queued)
        return say(`${name} has stopped, so the update wasn't installed.`)
      }
      if (!this.socketConnected || (!this.klippyConnected && !unseen)) return
      if (afterPrintDue(queued, this.printerState, updateWatch.status, Date.now()) === 'drop') return
      // While the printer can be seen, what it says outranks the yes.
      if (this.klippyConnected && printerAtWork(this.printerState, this.printJob, this.idleState)) return say('The printer is busy, so the update wasn\'t installed.')
      if (this.klippyConnected && this.heatersHot) return say(this.heatUnknown ? 'Control can\'t see how hot the printer is, so the update wasn\'t installed.' : 'The printer started heating, so the update wasn\'t installed.')
      if (updateWatch.status?.target_version !== version) return say('Another version is on offer now, so nothing was installed.')
      cancelAfterPrint()
      this.afterPrintRunner.run({ ...queued, to: version ?? queued.to }).catch(() => undefined)
    } finally {
      this.closeAsk = null
      this.asking = false
    }
  }

  /** Sends the queued install through the printer's own route, waits for the knob, records it only once it really started (KAN-9342). */
  afterPrintRunner = createAfterPrintRunner({
    post: (url, body, config) => this.updates.post(url, body, config),
    status: async () => {
      const r = await this.updates.get('/server/aux/update/status', { validateStatus: () => true })
      if (r.status !== 200 || !r.data || typeof r.data !== 'object') return null
      return ('result' in r.data ? (r.data as { result: AuxUpdateStatus }).result : r.data) as AuxUpdateStatus
    },
    fallback: () => { if (this.watchedIsOpen()) SocketActions.machineUpdateClient(otaComponent(this.$store.state.version.version_info)) },
    started: (from, to) => installStarted(from, to),
    notify: (text, type) => EventBus.bus.$emit('flashMessage', { text, type, open: true, timeout: type === 'warning' ? 60000 : 15000 })
  })

  get afterPrintWaitText (): string {
    return afterPrintWait.text
  }

  get displayName (): string {
    return printerNameParts(this.$store.getters['config/getDisplayName'] as string).name
  }

  /** The bar over every page while the printer installs an update, but on the Updating page itself. */
  get showUpdateBanner (): boolean {
    // The banner names no printer, so it is not shown on another printer's page (KAN-13817).
    if (this.foreignPrinterRoute || pageWaitsFor(this.$route)) return false
    const r = updateWatch.remembered
    return bannerVisible(r, updateWatch.now, updateWatch.answered) && this.printerFrame && this.socketConnected &&
      this.$route.name !== 'Updating' && updateWatch.printer === (activeSlug() ?? '')
  }

  get recoveryActive (): boolean {
    return !this.managedConsoleRoute && !this.foreignPrinterRoute && !this.otherPrinterRoute && this.printerFrame && this.connection.page
  }

  get recoveryWatchKey (): string {
    if (!this.recoveryActive) return ''
    const info = this.$store.getters['server/getInfo'] as { klippy_state?: string, klippy_connected?: boolean, components?: string[], moonraker_version?: string }
    const msg = this.$store.getters['printer/getKlippyStateMessage'] as string
    const faults = this.$store.state.printer?.printer?.m1_machine?.faults
    const held = cloudState.printers.find(p => p.id === cloudState.activePrinterId)
    return JSON.stringify([
      this.$store.state.config.apiUrl,
      cloudState.activePrinterId,
      held?.role ?? null,
      this.socketConnected,
      this.apiConnected,
      this.socketConnecting,
      this.authenticated,
      info?.klippy_state ?? '',
      !!info?.klippy_connected,
      info?.components?.length ?? 0,
      info?.moonraker_version ?? '',
      msg,
      this.$store.state.config.uiSettings.general.autoRecoverOnFault !== false,
      faults ?? null,
      hostPower.offAt ?? null,
      updateWatch.remembered?.phase ?? null,
      !!this.$store.state.version?.busy
    ])
  }

  @Watch('recoveryWatchKey')
  onRecoveryWatchKey (key: string) {
    if (!key) recoveryController.suspend()
    else recoveryController.evaluate()
  }

  reconnectPrinter () {
    if (this.$socket?.retryPending) {
      this.$socket.retryNow()
      return
    }
    const printerId = cloudState.activePrinterId
    if (printerId && this.cloudPrinter) {
      activateCloudPrinter(printerId).catch(() => {})
      return
    }
    // KAN-9628: the WebTransport session gets its own socket back. A remembered address is never dialled for it: the
    // last one may be this printer's plain ws://.
    if (isWebTransportApiUrl(this.$store.state.config?.apiUrl)) {
      if (!this.$socket?.overTransport) webTransportReopen()?.().catch(() => {})
      return
    }
    this.$socket?.connect()
  }

  @Watch('$store.state.config.apiUrl')
  onPrinterChanged () {
    this.wasConnected = this.socketConnected
  }

  get settingsSession () {
    return settingsPrinter(this.$store)
  }

  @Watch('settingsSession')
  onSettingsPrinterChanged () {
    resetGates()
    resetDevMode()
    refusedHere.disconnect = refusedHere.hotspotOff = refusedHere.hotspotEdit = false
  }

  /** What the connection shows: the page, a bar over it, or a screen of its own (services/connection/view). */
  get connection (): ConnectionView {
    if (this.foreignPrinterRoute) return { page: true, stale: false, banner: null, screen: null }
    const printer = cloudState.printers.find(p => p.id === cloudState.activePrinterId)
    // Status polling ticks this reactive clock even for offline printers.
    const status = printer ? cloudState.status[printer.id] : undefined
    const overBluetooth = !!printer && bluetoothCarrying(printer.id) && this.socketConnected && this.apiConnected
    // I-133: the status read going silent or failing twice is Offline too, within
    // seconds; and a printer answering over Bluetooth is not offline because the
    // console cannot see it.
    const silent = !!status && !status.reachable && status.error === 'offline'
    const presence = !printer || overBluetooth
      ? 'online'
      : silent ? 'offline' : consolePresence(printer, status?.updatedAt ?? Date.now())
    return connectionView({
      socketConnected: this.socketConnected,
      apiConnected: this.apiConnected,
      authenticated: this.authenticated,
      // A cloud printer being opened is connecting for the whole switch: its
      // first reads take seconds over Iroh, and "Can't reach" showed meanwhile.
      socketConnecting: beingOpened.token !== 'refused' && (this.socketConnecting || !!beingOpened.load ||
        beingOpened.token === 'pending' || (!!activationState.switching && activationState.switching === cloudState.activePrinterId)),
      wasConnected: this.wasConnected,
      stalled: this.socketStalled,
      printerIndependent: this.managedConsoleRoute || this.printerIndependentRoute,
      otherPrinter: this.otherPrinterRoute,
      cloudPresence: presence === 'online' ? null : presence,
      updating: !this.socketConnected && updateWatch.printer === (activeSlug() ?? '')
        ? offlineScreen(updateWatch.remembered, updateWatch.now, updateWatch.answered)
        : null
    })
  }

  /**
   * The contours behind the bar are for hosted Control pages outside the managed console and printer frame
   * (KAN-10434). The hosted-suite gate also keeps scene requests off a printer's own origin.
   */
  get showBanner (): boolean {
    return !this.managedConsoleRoute && !this.printerFrame && controlHomeV3(this.$store.getters['config/getHostConfig'])
  }

  /** All printers has the four cards at its top: there the band takes no room of its own and they lie over it. */
  get cardsOverBand (): boolean {
    return this.showBanner && this.$route.name === 'Printers'
  }

  get managedConsoleRoute (): boolean {
    return isManagedConsolePath(this.$route.path)
  }

  // The rail is a printer's pages, so only a printer's page has it; Printers
  // and the account's pages use the whole width.
  get showRail (): boolean {
    return !this.managedConsoleRoute && this.printerFrame && !this.isMobileViewport
  }

  /** The rail's width, as AppRail sets it: icons only below the lg breakpoint. */
  get railWidth (): number {
    return this.$vuetify.breakpoint.mdAndDown ? this.$globals.RAIL_WIDTH_COMPACT : this.$globals.RAIL_WIDTH
  }

  // Not on /slice: the slicer in its frame has its own bar at the bottom.
  get showTabBar (): boolean {
    return !this.managedConsoleRoute && this.printerFrame && this.isMobileViewport &&
      this.authenticated && this.socketConnected && !this.sliceRoute
  }

  get sliceRoute (): boolean {
    return this.$route.name === 'Slice' || this.$route.name === 'Slice (no printer)'
  }

  /** A framed app that is the page (route meta fullPage: Slice): no padding or width limit, the height under the bar. */
  get fullPage (): boolean {
    return !this.managedConsoleRoute && this.$route.meta?.fullPage === true
  }

  // Each printer page is named above its content, with its section's pages
  // as tabs. Not the slicer, which fills the page with its own bar; on a
  // phone the console and G-code preview keep that height for the tool.
  get showPageHeader (): boolean {
    // The Library and the account (KAN-532) draw their own titles: they aren't the printer's sections.
    if (!this.printerFrame || this.otherPrinterRoute || this.sliceRoute || this.$route.name?.startsWith('Library') || this.$route.name?.startsWith('Account')) return false
    // Shown with the page: while connected, and through a drop, when the page keeps its last view.
    if (!this.connection.page || this.connection.screen) return false
    // On a phone, Overview leads with the printer itself; the top bar names it.
    return !(this.isMobileViewport && this.currentPage === '/')
  }

  get columnCount (): number {
    return this.$store.state.config.containerColumnCount as number
  }

  get fileDropRoot () {
    if (this.foreignPrinterRoute) return false
    return this.$route.meta?.fileDropRoot
  }

  get loading () {
    return this.hasWait(this.$waits.onLoadLanguage)
  }

  // While a language loads, the shell is blank. Not on /slice: Fluidd's
  // settings are each printer's, so a switch of printer loads that printer's
  // language again, and a blank shell would unmount the slicer's frame, which
  // stays while Fluidd switches. The shell keeps the language it shows until
  // the new one has loaded, so nothing reads untranslated meanwhile.
  get blankedForLanguage (): boolean {
    return this.loading && !this.managedConsoleRoute && !this.sliceRoute
  }

  get progress (): number {
    const progress = this.$store.getters['printer/getPrintProgress'] as number
    return Math.floor(progress * 100)
  }

  get pageTitle () {
    const slug = this.$route.params.printer
    const routeName = (this.$route.name || '').replace(/ \(no printer\)$/, '')
    const fallback = routeName.startsWith('Help') ? 'Help' : routeName.startsWith('Warranty') ? 'Warranty' : routeName
    const page = slug ? pageLabel(pageOfRoute(this.$route)) ?? fallback : fallback
    const printer = !slug || this.managedConsoleRoute
      ? ''
      : this.foreignPrinterRoute
        ? foreignRecordForSlug(slug)?.name ?? 'Other printer'
        // The tab names the printer of the page, as the bar and the stop do (KAN-13817).
        : waitingPageName(this.$store, this.$route) ?? shownPrinterName(this.$store.getters['config/getDisplayName'] || '', slug)
    return [printer, page].filter(Boolean).join(' · ')
  }

  get pageIcon (): LinkPropertyHref[] {
    if (this.managedConsoleRoute) return []

    const iconDataUrl = this.printInProgressIconDataUrl || this.defaultIconDataUrl

    return [
      {
        rel: 'icon',
        type: 'image/svg+xml',
        sizes: '32x32',
        href: iconDataUrl
      },
      {
        rel: 'icon',
        type: 'image/svg+xml',
        sizes: '16x16',
        href: iconDataUrl
      }
    ]
  }

  get pageMeta (): MetaPropertyName[] {
    return [
      {
        name: 'theme-color',
        content: this.primaryColor
      }
    ]
  }

  get printInProgressIconDataUrl () {
    // The tab's icon never shows one printer's progress on another's page (KAN-13817).
    if (this.printerPrinting && !pageWaitsFor(this.$route)) return progressFavicon(this.progress, this.primaryColor)
  }

  get defaultIconDataUrl () {
    const logoWithColor = `<svg width="56" height="56" viewBox="0 0 56 56" xmlns="http://www.w3.org/2000/svg"><g><path fill="${this.primaryOffsetColor}" d="m 14.853368,33.756571 11.61619,9.661168 c 0.130777,0.111917 0.271485,0.207659 0.419213,0.286738 v 0 l 0.0018,9.59e-4 0.04421,0.02288 0.01682,0.0084 0.03004,0.01466 0.02772,0.01301 0.02085,0.0096 0.03643,0.01614 0.0112,0.0048 c 0.261834,0.111457 0.538454,0.172946 0.816165,0.185089 v 0 l 0.0094,4.66e-4 0.04421,0.0014 0.01743,3.11e-4 0.03579,1.57e-4 0.03113,-1.57e-4 0.01976,-3.11e-4 0.04638,-0.0016 0.0066,-1.57e-4 c 0.278332,-0.01219 0.555886,-0.07379 0.818498,-0.185864 v 0 l 0.0076,-0.0031 0.04141,-0.01836 0.01581,-0.0072 0.03019,-0.01433 0.03192,-0.01548 0.01367,-0.0071 0.04375,-0.02273 0.0048,-0.0023 c 0.147428,-0.07893 0.287828,-0.174502 0.418278,-0.28627 v 0 L 40.390591,34.385713 46.037415,38.112852 27.999766,56 9.242502,37.397936 Z m 0.408314,-14.451202 11.425655,7.349201 c 0.406292,0.266969 0.859439,0.40053 1.312586,0.400687 0.452679,0 0.90536,-0.133247 1.311963,-0.400064 v 0 l 11.426278,-7.349045 8.736349,4.462197 -21.47459,17.859067 -21.47459,-17.86031 z M 27.999923,0 52.420045,8.9925786 27.999923,24.698769 3.579955,8.9913323 Z" /><path fill="${this.primaryColor}" d="m 28,0 -0.134766,0.05078125 h 0.150391 V 24.689453 L 52.419922,8.9921875 Z m 12.738281,19.306641 -11.425781,7.347656 -0.05859,0.03906 c -0.386465,0.238992 -0.812514,0.358329 -1.238281,0.361329 v 14.558595 l 21.45898,-17.845703 z m -0.347656,15.080078 -10.859375,9.03125 c -0.13045,0.111767 -0.270596,0.206206 -0.417969,0.285156 l -0.0059,0.002 -0.04297,0.02344 -0.01367,0.0078 -0.0332,0.01563 -0.0293,0.01367 -0.01563,0.0078 -0.04102,0.01758 -0.0078,0.0039 c -0.26261,0.112075 -0.540027,0.173357 -0.818359,0.185547 h -0.0078 l -0.04492,0.002 h -0.02148 -0.01563 V 55.984375 L 46.037109,38.113281 Z" /></g></svg>`

    return `data:image/svg+xml;base64,${btoa(logoWithColor)}`
  }

  get customStyleSheet () {
    return this.$store.getters['config/getCustomThemeFile']('custom', ['.css'])
  }

  /**
   * The active printer's state kept for the next load's cached view
   * (KAN-525), at most once every 5 s; changes inside that are drawn by the
   * next one, and leaving the tab saves on the spot.
   */
  get snapshotStatusLine (): string {
    const p = this.$store.state.printer.printer
    if (!p) return ''
    const progress = Math.floor((this.$store.getters['printer/getPrintProgress'] as number) * 100)
    return [
      this.displayName,
      p.print_stats?.state ?? '',
      p.print_stats?.filename ?? '',
      progress,
      Math.round(p.extruder?.temperature ?? 0),
      Math.round(p.heater_bed?.temperature ?? 0)
    ].join('|')
  }

  snapshotSavedAt = 0

  @Watch('snapshotStatusLine')
  onSnapshotStatusLine (line: string) {
    if (!line) return
    const now = Date.now()
    if (now - this.snapshotSavedAt < 5000) return
    this.snapshotSavedAt = now
    this.saveSnapshotStatus()
  }

  saveSnapshotStatus () {
    const slug = activeSlug()
    const p = this.$store.state.printer.printer
    if (!slug || !p) return
    const progress = Math.floor((this.$store.getters['printer/getPrintProgress'] as number) * 100)
    const state = (p.print_stats?.state as string | undefined) ?? 'ready'
    saveSnapshotStatus(slug, {
      name: this.displayName,
      state,
      label: state === 'printing' ? `${progress}%` : state === 'paused' ? 'Paused' : state.charAt(0).toUpperCase() + state.slice(1),
      file: (p.print_stats?.filename as string | undefined) || null,
      progress,
      nozzle: typeof p.extruder?.temperature === 'number' ? Math.round(p.extruder.temperature) : null,
      bed: typeof p.heater_bed?.temperature === 'number' ? Math.round(p.heater_bed.temperature) : null
    })
  }

  onVisibilitySave () {
    if (document.hidden) this.saveSnapshotStatus()
  }

  @Watch('customStyleSheet')
  async onCustomStyleSheet (value: string) {
    if (!value) {
      return
    }

    const url = await this.createFileUrlWithToken(value, 'config')

    const oldCustomStylesheet = document.getElementById('customStylesheet')

    if (oldCustomStylesheet) {
      oldCustomStylesheet.setAttribute('href', url)
      return
    }

    const linkElement = document.createElement('link')

    linkElement.rel = 'stylesheet'
    linkElement.type = 'text/css'
    linkElement.id = 'customStylesheet'
    linkElement.href = url

    document.head.appendChild(linkElement)
  }

  get customBackgroundImage () {
    return this.$store.getters['config/getCustomThemeFile']('background', ['.png', '.jpg', '.jpeg', '.gif'])
  }

  @Watch('customBackgroundImage')
  async onCustomBackgroundImage (value: string) {
    if (!value) {
      return
    }

    const url = await this.createFileUrlWithToken(value, 'config')

    this.customBackgroundImageStyle = {
      backgroundImage: `url(${url})`,
      backgroundSize: 'cover',
      backgroundAttachment: 'fixed',
      backgroundRepeat: 'no-repeat'
    }
  }

  get enableKeyboardShortcuts (): boolean {
    return this.$store.state.config.uiSettings.general.enableKeyboardShortcuts
  }

  stopNetworkWatch: (() => void) | null = null

  /**
   * The one owner of reconnect-on-online (KAN-9446): reconnect the printer that is open, on the route it is on, as Try
   * again does. The socket's own backoff restarts too; nothing waits for a click.
   */
  onNetworkReturned () {
    // An open or move already running (a person's, auto mode's, a Bluetooth retry) is the one reconnecting.
    if (activationState.switching || openInFlight()) return
    // A printer whose open failed (its "Couldn't open" page is up): open it again, with no click.
    if (this.foreignPrinterRoute) {
      const slug = String(this.$route.params.printer)
      if (activationState.error && !activationState.pairing && resolveSlug(slug)) {
        activationState.error = null
        openPrinterAt(slug).catch(() => {})
      }
      return
    }
    // An open socket is never torn down here (only its HTTP side may be what is missing).
    if (this.$store.state.socket.open || (this.socketConnected && this.apiConnected)) return
    if (this.printerIndependentRoute) return
    activationState.error = null
    this.reconnectPrinter()
  }

  mounted () {
    this.stopNetworkWatch = onNetworkBack(() => this.onNetworkReturned())
    this.endInstallOnStop()
    this.mountedAt = performance.now()
    // The loader's 6 s hold on 'connecting' ends even when nothing changes.
    setTimeout(() => {
      this.loaderHoldOver = true
      if (this.loaderReady) this.dismissLoader()
    }, 6000)
    window.addEventListener('dragover', this.handleDragOver)
    window.addEventListener('dragenter', this.handleDragOver)
    window.addEventListener('dragleave', this.handleDragLeave)
    window.addEventListener('drop', this.handleDrop)
    // Capture: the stop's key is heard before anything on the page can take it (KAN-13219).
    window.addEventListener('keydown', this.onStopKey, true)
    window.addEventListener('keydown', this.handleKeyDown, false)
    document.addEventListener('visibilitychange', this.onVisibilitySave)
    this.darkQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null
    this.darkQuery?.addEventListener?.('change', this.onSystemDark)
    recoveryController.attach(this.$store, {
      reconnect: () => this.reconnectPrinter(),
      evaluateImmediately: this.recoveryActive
    })
    if (!this.recoveryActive) recoveryController.suspend()

    // this.onLoadLocale(this.$i18n.locale)
    EventBus.bus.$on('flashMessage', (payload: FlashMessage) => {
      if (givesWay(payload, this.flashMessageState)) return
      this.flashMessageState.text = (payload && payload.text) || undefined
      this.flashMessageState.type = (payload && payload.type) || undefined
      this.flashMessageState.timeout = (payload && payload.timeout !== undefined) ? payload.timeout : undefined
      this.$set(this.flashMessageState, 'action', payload?.action)
      this.flashMessageState.open = true
    })

    const legacyElementsSelectors = [
      "link[rel*='icon'][type='image/png']",
      "meta[name='theme-color']"
    ]

    for (const legacyElementsSelector of legacyElementsSelectors) {
      const legacyElements = document.querySelectorAll(legacyElementsSelector)

      legacyElements.forEach(item => {
        const parentElement = item.parentElement

        if (parentElement) {
          parentElement.removeChild(item)
        }
      })
    }
  }

  beforeDestroy () {
    this.stopNetworkWatch?.()
    this.stopPressOff?.()
    this.afterPrintRunner.stop()
    if (this.unseenTimer !== null) window.clearTimeout(this.unseenTimer)
    window.removeEventListener('dragover', this.handleDragOver)
    window.removeEventListener('dragenter', this.handleDragOver)
    window.removeEventListener('dragleave', this.handleDragLeave)
    window.removeEventListener('drop', this.handleDrop)
    window.removeEventListener('keydown', this.onStopKey, true)
    window.removeEventListener('keydown', this.handleKeyDown)
    document.removeEventListener('visibilitychange', this.onVisibilitySave)
    this.darkQuery?.removeEventListener?.('change', this.onSystemDark)
    recoveryController.detach()
  }

  darkQuery: MediaQueryList | null = null

  onSystemDark (event: MediaQueryListEvent) {
    this.$store.dispatch('config/applySystemDark', event.matches)
  }

  handleDragOver (event: DragEvent) {
    if (
      this.fileDropRoot &&
      event.dataTransfer &&
      hasFilesInDataTransfer(event.dataTransfer)
    ) {
      event.preventDefault()

      this.dragState = true

      event.dataTransfer.dropEffect = 'copy'
    }
  }

  handleDragLeave (event: DragEvent) {
    if (this.fileDropRoot) {
      event.preventDefault()

      if (
        event.target instanceof HTMLElement &&
        event.target.className.includes('fluidd')
      ) {
        this.dragState = false
      }
    }
  }

  async handleDrop (event: DragEvent) {
    const root = this.fileDropRoot

    if (root) {
      event.preventDefault()

      this.dragState = false

      if (event.dataTransfer) {
        const files = await getFilesFromDataTransfer(event.dataTransfer)

        if (files) {
          // On a printer's pages, a model is Slice's to open, not a file to
          // keep; G-code goes in, and one file on its own is offered to print.
          const models = root === 'gcodes' ? files.filter(f => isModelFile(f.file.name)) : []
          const rest = files.filter(f => !models.includes(f))
          // The File objects go with it: Open Slice hands them to the slicer (KAN-2191).
          if (models.length) EventBus.bus.$emit('model-dropped', models.map(f => f.file))
          if (!rest.length) return

          const pathWithRoot = this.$store.getters['files/getCurrentPathByRoot'](root) as string || ''
          const path = pathWithRoot === root
            ? ''
            : pathWithRoot.substring(root.length + 1)

          const wait = `${this.$waits.onFileSystem}/${pathWithRoot}/`

          this.$store.dispatch('wait/addWait', wait)

          const uploaded = await this.uploadFiles(rest, path, root, false)

          this.$store.dispatch('wait/removeWait', wait)

          // Only a file that really uploaded is offered to print.
          const gcodes = rest.filter(f => isGcodeFile(f.file.name) && !f.path &&
            uploaded !== false && uploaded.includes(path ? `${path}/${f.file.name}` : f.file.name))
          if (root === 'gcodes' && gcodes.length === 1) {
            EventBus.bus.$emit('job-ready', path ? `${path}/${gcodes[0].file.name}` : gcodes[0].file.name)
          }
        }
      }
    }
  }

  /**
   * Ctrl+Shift+E, whatever the page is doing with keys, and also with keyboard shortcuts switched off: that switch is
   * for convenience, and the stop is never behind it (KAN-13219).
   */
  onStopKey (event: KeyboardEvent) {
    // A printer's own page keeps the key for its printer. Elsewhere, with the Bluetooth set-up window open or on a set-up's
    // own page, it is the stop of the printer being set up.
    const held = setupStopForKey()
    const onIts = isPrinterPage(this.$route)
    const setup = held && !onIts && (held.overPage || isSetupPage(this.$route.name)) ? held : undefined
    if (keyboardEventToKeyboardShortcut(event) !== 'Ctrl+Shift+E' || (!setup && this.foreignPrinterRoute)) return
    event.preventDefault()
    event.stopImmediatePropagation()

    // Held down, the key repeats: one press is one stop. A new press is a new one.
    if (event.repeat) return
    let joined: ReturnType<typeof withWindowsWays> = null
    // Whatever goes wrong with the window, the page's stop goes as ever.
    try {
      if (onIts && held) joined = withWindowsWays(openPrinter(this.$store), held)
    } catch (error) { console.error('Emergency stop: the set-up window\'s connection could not be read', error) }
    if (setup) setup.stop()
    else if (joined) sendStop(joined)
    else this.emergencyStop()
  }

  handleKeyDown (event: KeyboardEvent) {
    if (!this.enableKeyboardShortcuts) {
      return
    }

    const shortcut = keyboardEventToKeyboardShortcut(event)

    // The page is from before the connection dropped: every other key waits for it. The stop does not (KAN-12607).
    if (this.connection.stale) {
      return
    }

    if (eventTargetIsContentEditable(event)) {
      return
    }

    if (this.handleGoKey(event, shortcut)) {
      return
    }

    // The page's printer is not open yet: these would act on the one that still is.
    const waiting = pageWaitsFor(this.$route)
    if (waiting && ['u', 'Shift+C', 'Shift+P', 'Shift+H'].includes(shortcut)) {
      event.preventDefault()
      EventBus.$emit(`Not sent. ${notOpenYet(waiting)}`, { type: 'warning', timeout: 5000 })
      return
    }

    switch (shortcut) {
      // The same page of the printer before or after this one.
      case '[':
      case ']': {
        const current = this.foreignPrinterRoute ? this.$route.params.printer : activeSlug()
        const next = this.printerFrame ? stepPrinter(current, shortcut === ']' ? 1 : -1) : null
        if (next) {
          event.preventDefault()
          this.$router.push(samePageFor(this.$route, next)).catch(() => {})
        }
        return
      }

      case 'u':
        if (!this.foreignPrinterRoute && this.printerFrame && this.socketConnected) {
          event.preventDefault()
          EventBus.bus.$emit('upload-file')
        }
        return

      case 'f':
        if (this.$route.name === 'Camera') {
          event.preventDefault()
          EventBus.bus.$emit('camera-fullscreen')
        }
        return
    }

    if (this.foreignPrinterRoute || !this.klippyReady) {
      return
    }

    switch (shortcut) {
      case 'Shift+C':
        if (
          this.printerPrinting ||
          this.printerPaused
        ) {
          event.preventDefault()

          this.cancelPrint()
        }
        break

      case 'Shift+P': {
        const held = cloudState.printers.find(p => p.id === cloudState.activePrinterId)
        if (cloudControlBlocked(held)) return

        if (this.printerPrinting) {
          event.preventDefault()

          this.pausePrint()
        } else if (this.printerPaused) {
          event.preventDefault()

          this.resumePrint()
        }
        break
      }

      case 'Shift+H':
        // Only on a page of the printer that is connected: on All printers nobody sees which one would move.
        if (!this.connectedPrinterPage) return
        event.preventDefault()

        // Held down, the key repeats: one press is one Home.
        if (!event.repeat) this.homeAll()
        break
    }
  }

  /** G then a letter: G P every printer, G A your account, G O this printer's Overview, G J its Jobs. */
  handleGoKey (event: KeyboardEvent, shortcut: string): boolean {
    const step = this.goKeys.feed(shortcut, Date.now())
    if (!step) return false
    event.preventDefault()
    if (step.kind === 'start') return true

    let to: string | null = null
    if (step.key === ALL_PRINTERS_KEY) {
      to = '/'
    } else if (step.key === ACCOUNT_KEY) {
      to = scopedPath('/account', activeSlug())
    } else if (activeSlug() || this.foreignPrinterRoute) {
      const section = sectionForKey(step.key, this.sectionContext)
      const page = PAGE_KEYS.find(p => p.key === step.key)
      if (section) to = this.sectionTo(section)
      else if (page && !this.foreignPrinterRoute) to = `${scopedPath(page.path, activeSlug())}${page.hash ?? ''}`
    }
    if (to && to !== this.$route.fullPath) this.$router.push(to).catch(() => {})
    return true
  }
}
</script>

<style lang="scss" scoped>
  .muon-shell--banner {
    --muon-banner-height: 96px;
  }

  .muon-shell {
    background: var(--m3d-bg);
    color: var(--m3d-text);
  }

  .muon-main {
    background: var(--m3d-bg);
  }

  .connection-lines {
    display: contents;
  }

  .muon-content {
    position: relative;
    z-index: 1;
  }

  // A framed app that is the page (Slice): the height under the bar, banners above it, the app taking the rest.
  .muon-content--full {
    display: flex;
    flex-direction: column;
    max-width: none;
    height: calc(100vh - var(--muon-bar-height, 64px) - var(--muon-banner-height, 0px));
    height: calc(100dvh - var(--muon-bar-height, 64px) - var(--muon-banner-height, 0px));
    padding: 0;
  }

  // A page from before the connection dropped: its numbers are out of date
  // and its controls would send into nothing, so it is greyed and still.
  .muon-stale {
    filter: grayscale(0.5);
    opacity: 0.55;
    pointer-events: none;
    transition: opacity 0.3s ease;
    user-select: none;
  }

  // The page starts right of the rail from its first paint. Vuetify only
  // moves it there once the rail has registered its width, and a page that
  // paints before then (a slow printer, a busy first render) drew under it.
  // v-main also animates its padding, so the page slid out from under the
  // rail for a fifth of a second when the rail appeared (filmed on Boxwood):
  // the rail is there from the start, so nothing animates.
  .muon-shell--rail .muon-main {
    padding-left: var(--muon-rail-width) !important;
  }

  .muon-main {
    transition: none !important;
  }

  @media (max-width: 599px) {
    .muon-shell--banner {
      --muon-banner-height: 72px;
    }
  }

  // The cards lie over the band (PrintCards): it reaches to just under them, and the page starts right below the bar.
  // The first-printer welcome has no cards, so there the band keeps its own room.
  .muon-shell--cards-over-band:not(:has([data-tid='printers-welcome'])) {
    --muon-banner-height: 168px;

    .control-banner {
      margin-bottom: calc(-1 * var(--muon-banner-height));
      -webkit-mask-image: linear-gradient(#000 55%, transparent);
      mask-image: linear-gradient(#000 55%, transparent);
    }

    // What stands between the band and the page stays in front of it.
    .setup-line {
      position: relative;
      z-index: 1;
    }
  }

  // The row of plain links is lower, and so is the band behind it.
  .muon-shell--cards-over-band:not(:has([data-tid='printers-welcome'])):has(.print-cards[data-small]) {
    --muon-banner-height: 96px;
  }

  // Room for the tab bar, so the last card can scroll clear of it.
  .muon-shell--tabbed .muon-content {
    padding-bottom: calc(96px + env(safe-area-inset-bottom)) !important;
  }
</style>
