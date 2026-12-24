<template>
  <foreign-printer-slice v-if="foreignPrinter" />
  <div
    v-else
    class="slice-view"
    :class="{ 'slice-view--part': partOfPage }"
    data-test="slice-view"
    data-tid="slice-view"
  >
    <h1
      class="d-sr-only"
      data-tid="page-title"
    >
      Slice
    </h1>
    <iframe
      v-if="url && present === 'present'"
      ref="frame"
      class="slice-view__frame"
      :class="{ 'slice-view__frame--waiting': !ready }"
      title="Muon3D Slicer"
      allow="clipboard-write; fullscreen"
      referrerpolicy="no-referrer"
      :sandbox="sandbox"
      @load="onFrameLoad"
    />
    <div
      v-else-if="!url || present === 'absent'"
      class="slice-view__missing"
      data-tid="slice-missing"
    >
      <span class="slice-view__icon">
        <frame-icon name="slice" />
      </span>
      <b>The slicer isn't here</b>
      <span>{{ $t('app.slicer.msg.no_slicer') }}</span>
      <button
        v-if="url"
        type="button"
        class="cbtn"
        data-tid="slice-retry"
        @click="retryProbe"
      >
        <frame-icon
          name="refresh"
          small
        />
        Look again
      </button>
    </div>

    <div
      v-if="url && present !== 'absent' && !ready"
      class="slice-view__opening"
      role="status"
      data-tid="slice-opening"
    >
      <span
        class="slice-view__spinner"
        aria-hidden="true"
      />
      Opening the slicer…
    </div>

    <print-confirm-dialog
      :request="dialogRequest"
      :loaded="dialogLoaded"
      :file-material="dialogMaterial"
      @answer="handleAnswer"
    />

    <print-to-printers-dialog
      :request="manyDialogRequest"
      :send-deps="manySendDeps"
      @progress="handleManyProgress"
      @done="handleManyDone"
      @cancel="handleManyCancel"
    />
  </div>
</template>

<script lang="ts">
import { allowsCredentials } from '@/services/printer-credentials'
import { Component, Mixins } from 'vue-property-decorator'
import { watch } from 'vue'
import type { Route, NavigationGuardNext } from 'vue-router'
import { consola } from 'consola'
import BrowserMixin from '@/mixins/browser'
import ControlMixin from '@/mixins/control'
import { readLook } from '@/services/slicer-bridge/look'
import { listenForSlicerSignIn } from '@/services/slicer-bridge/signIn'
import { hostSetup, type ActiveSpool } from '@/services/slicer-bridge/setup'
import type {
  HostSetup,
  ManyPrintParams,
  ManyProgress,
  ManyResult,
  ModelsOpen,
  PrinterMaterial
} from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'
import PrintConfirmDialog, { type LoadedMaterial, type PrintConfirmRequest } from '@/components/slicer/PrintConfirmDialog.vue'
import PrintToPrintersDialog from '@/components/slicer/PrintToPrintersDialog.vue'
import { startSlicerHost, type SlicerHost } from '@/services/slicer-bridge/host'
import { createPrintManySendDeps, type PrintManySendDeps } from '@/services/slicer-bridge/printManyRoutes'
import { readFluiddSelection } from '@/services/slicer-bridge/fluidd'
import { entryAt } from '@/store/config/entry-at'
import type { InstanceConfig } from '@/store/config/types'
import { configuredSlicerUrl, CROSS_ORIGIN_SANDBOX, probeSlicer, resetSlicerProbe, slicerPresence, type SlicerPresence } from '@/services/slicer-bridge/slicerUrl'
import { isBoundToPrinterTransport } from '@/services/managed-session/httpTransportBinding'
import type { ConfirmAnswer, ConfirmRequest } from '@/services/slicer-bridge/vendor/printer-client/bridge/host'
import { printerError } from '@/services/slicer-bridge/vendor/printer-client/errors/kinds'
import { cancelledError } from '@/services/slicer-bridge/vendor/printer-client/errors/parse'
import { LIBRARY_URL } from '@/services/suite/products'
import { createFluiddLibrary, showsPromiseWords, slicerLibraryStatus } from '@/services/slicer-bridge/library'
import { createFluiddAccount } from '@/services/slicer-bridge/account'
import { addModelText, handOverModels, heldModels, heldPreparation, sliceYourselfText, type Preparation } from '@/services/slicer-bridge/handover'
import { noteSlicerFeatures } from '@/services/slicer-bridge/features'
import { sendPrepared } from '@/services/slicer-bridge/prepared'
import { libraryStatus, refreshLibrary, watchLibraryAccount } from '@/services/library/store'
import { wantsColourFrom, wantsFrom } from '@/services/jobs/preprint'
import { filamentSaidBy } from '@/services/control/filament-record'
import { EventBus } from '@/eventBus'
import { isForeignSlug } from '@/services/printer-pages'
import ForeignPrinterSlice from '@/components/foreign/ForeignPrinterSlice.vue'

/** How often, and how far apart, the printer is asked what a file it was just sent was sliced for. */
const FILE_MATERIAL_TRIES = 8
const FILE_MATERIAL_RETRY_MS = 1000

/** How long held models wait for the slicer's welcome (its features are watched for 30 s). */
const HELD_MODELS_WAIT_MS = 35_000

interface OpenDialog {
  request: ConfirmRequest;
  resolve: (answer: ConfirmAnswer) => void;
  reject: (error: unknown) => void;
}

interface OpenManyDialog {
  params: ManyPrintParams;
  progress: (step: ManyProgress) => void;
  resolve: (result: ManyResult) => void;
  reject: (error: unknown) => void;
  cleanup: () => void;
}

/**
 * Fluidd › Slice: the Muon3D Slicer in a frame (its embed.html, from
 * VUE_MUON_SLICER_URL, framed only once probeSlicer found it there), hosted
 * over printer-bridge/1
 * (services/slicer-bridge/host.ts). The slicer slices for the printer
 * Fluidd has selected and sends to it through Fluidd's own connection; a
 * print starts only from Fluidd's dialog (PrintConfirmDialog.vue).
 *
 * The frame stays while Fluidd switches printer: the slicer is told of the
 * new printer and keeps its plates. Leaving /slice with changes the slicer
 * has not saved asks first.
 *
 * The Fluidd integration (KAN-511, muon3d-slicer docs/fluidd-integration.md):
 * the slicer is told Fluidd's look and what the selected printer has loaded,
 * each again when it changes. The slicer receives no Control layout mode
 * (KAN-550, route meta noMode).
 *
 * The slicer is the page (route meta fullPage, App.vue): its frame fills the
 * height under the bar and the width beside the rail, with no heading, chips
 * or card of Control's own, so Slice in Control is the slicer as
 * slicer.muon3d.com draws it (one slicer to maintain). The printer it slices
 * for and what that printer has loaded are the slicer's Setup card; whether
 * the printer is online is the bar's. A slicer that draws itself as a part of
 * the page (its hello lists ui.look) gets a transparent frame.
 *
 * The account's Library (KAN-521, printer-client 0.4.0): the slicer saves
 * to it and opens from it through Fluidd (services/slicer-bridge/library.ts),
 * and hears library.status whenever sign-in, consent or the preferences
 * change. "Open in Slice" on the Library page comes here with ?library=<id>:
 * once the slicer is welcomed, it is sent library.open.
 */
@Component({
  components: {
    PrintConfirmDialog,
    PrintToPrintersDialog,
    ForeignPrinterSlice
  }
})
export default class Slice extends Mixins(ControlMixin, BrowserMixin) {
  host: SlicerHost | null = null
  /** The slicer draws itself as a part of the page (its hello listed ui.look). */
  partOfPage = false
  /**
   * Whether the frame shows. Until the slicer has said hello and drawn a
   * frame in Fluidd's look, the frame is hidden behind "Opening the slicer…",
   * so its first paint (a blank page, white in a browser that gives a frame
   * its own colour scheme) never shows. An older slicer that never says
   * hello shows on its load, a moment later.
   */
  ready = false
  readyTimer = 0
  styleObserver: MutationObserver | null = null
  setupFrame = 0
  dialog: OpenDialog | null = null
  /** What the file in the dialog was sliced for, once the printer has read it. */
  dialogMaterial: { material: string, colour: string | null } | null = null
  manyDialog: OpenManyDialog | null = null
  manySendDeps: PrintManySendDeps | null = null
  dirty = false
  closed = false
  stopWatching: (() => void) | null = null
  stopSignIn: (() => void) | null = null
  signInLeaving = false

  get foreignPrinter (): boolean {
    return isForeignSlug(this.$route?.params.printer)
  }

  get url (): URL | null {
    return configuredSlicerUrl()
  }

  get present (): SlicerPresence {
    return slicerPresence.state
  }

  /** Looks for the slicer again, as a fresh page would, and opens it if it's there now. */
  async retryProbe () {
    resetSlicerProbe()
    if (!await probeSlicer(this.url)) return
    await this.$nextTick()
    this.startHost()
  }

  get sandbox (): string | undefined {
    const url = this.url
    return url && url.origin !== window.location.origin ? CROSS_ORIGIN_SANDBOX : undefined
  }

  get theme (): 'light' | 'dark' {
    return this.$vuetify.theme.dark ? 'dark' : 'light'
  }

  get density (): 'compact' | 'touch' {
    return this.isMobileViewport ? 'touch' : 'compact'
  }

  /** What changes Fluidd's look: the theme, its colour, and the page style (flat or glass). */
  get lookKey (): string {
    const themes = this.$vuetify.theme.themes as Record<string, Record<string, unknown>> | undefined
    return `${this.theme}|${String(themes?.[this.theme]?.primary ?? '')}`
  }

  readLook () {
    const root = (document.querySelector('.v-application') as HTMLElement | null) ?? document.documentElement
    return readLook(root, this.theme)
  }

  /**
   * What the selected printer has loaded, and the material table
   * (setup.ts). Nothing Fluidd can't read yet stops the slicer: it gets no
   * material, and the next change sends it again.
   */
  get currentSetup (): HostSetup {
    try {
      const spool = this.$store.getters['spoolman/getActiveSpool'] as ActiveSpool | null | undefined
      const heated = this.material ? this.materialChoices.find(c => c.presetId === this.material?.id) ?? null : null
      return hostSetup({ spool: spool ?? null, loaded: this.loadedMaterial, loadedColour: this.loadedColour, heated, choices: this.materialChoices })
    } catch {
      return { material: null, materials: [] }
    }
  }

  get dialogRequest (): PrintConfirmRequest | null {
    const request = this.dialog?.request
    if (!request) return null
    const extra = request as { filament_type?: string, metadata?: { filament_type?: string } }
    const filament_type = extra.filament_type ?? extra.metadata?.filament_type
    return {
      printer: request.printer.name,
      paths: request.paths,
      mode: request.mode,
      plateClear: request.plateClear,
      ...(filament_type ? { filament_type } : {})
    }
  }

  get manyDialogRequest (): ManyPrintParams | null {
    return this.manyDialog?.params ?? null
  }

  /**
   * What the printer has loaded, beside the file in the print check. A
   * filament picked in the slicer is what the file is for: it is not shown as
   * loaded, and the check asks for a look ("Check by eye"), never "Matches".
   */
  get dialogLoaded (): LoadedMaterial | null {
    try {
      const filament = this.loadedFilament
      const saidBy = filamentSaidBy(this.$store.state.printer?.printer?.save_variables?.variables)
      if (!filament.loaded && !filament.name) return null
      if (saidBy === 'slicer') return { loaded: filament.loaded, name: null, colour: null, confirmed: false }
      return { loaded: filament.loaded, name: filament.name, colour: this.loadedColour, confirmed: saidBy === 'person' }
    } catch {
      return null
    }
  }

  async mounted () {
    if (this.foreignPrinter) {
      this.openHeldModels(true)
      return
    }
    window.addEventListener('beforeunload', this.handleBeforeUnload)
    EventBus.bus.$on('models-held', this.handleModelsHeld)
    watchLibraryAccount()
    refreshLibrary().catch(() => {})
    // Held models wait for the slicer's welcome only so long: then they're let go, with the Add model message.
    this.heldTimer = window.setTimeout(() => this.openHeldModels(true), HELD_MODELS_WAIT_MS)
    if (!await probeSlicer(this.url)) {
      this.openHeldModels(true)
      return
    }
    await this.$nextTick()
    this.startHost()
  }

  heldTimer = 0

  /** Open Slice while /slice is open: the page takes them now, or once the slicer is welcomed. */
  handleModelsHeld () {
    window.clearTimeout(this.heldTimer)
    this.heldTimer = window.setTimeout(() => this.openHeldModels(true), HELD_MODELS_WAIT_MS)
    this.openHeldModels()
  }

  startHost () {
    const url = this.url
    const frame = this.$refs.frame as HTMLIFrameElement | undefined
    if (this.foreignPrinter || !url || !frame || this.host || this.closed) return
    let storage: Storage | undefined
    try { if (allowsCredentials()) storage = window.sessionStorage } catch { /* storage is optional */ }
    this.stopSignIn = allowsCredentials()
      ? listenForSlicerSignIn({
        target: window,
        frame,
        url,
        storage,
        address: () => `${window.location.pathname}${window.location.search}${window.location.hash}`,
        accountStatus: status => this.host?.bridge.accountStatus(status),
        reload: () => { frame.src = url.href },
        leaving: value => { this.signInLeaving = value }
      })
      : null
    this.manySendDeps = createPrintManySendDeps({
      http: this.$httpClient,
      remote: () => isBoundToPrinterTransport(this.$httpClient),
      apiUrl: () => this.$store.state.config?.apiUrl,
      endpointId: () => entryAt(this.$store.state.config?.instances as InstanceConfig[] | undefined, this.$store.state.config?.apiUrl)?.endpointId
    })
    this.host = startSlicerHost({
      frame,
      slicerUrl: url,
      store: this.$store,
      http: this.$httpClient,
      selection: () => readFluiddSelection(this.$store),
      remote: () => isBoundToPrinterTransport(this.$httpClient),
      fetchIdentity: this.identityFetcher(),
      confirm: (request) => this.confirm(request),
      printMany: (params, progress, signal) => this.printMany(params, progress, signal),
      theme: this.theme,
      density: this.density,
      look: this.readLook(),
      setup: (key) => (key === this.host?.printer()?.key ? this.currentSetup : null),
      onMaterial: (key, material) => { if (key === this.host?.printer()?.key) this.takeMaterial(material) },
      library: createFluiddLibrary({ showsWords: () => showsPromiseWords(this.host?.bridge.clientFeatures), browse: () => { window.open(LIBRARY_URL, '_blank', 'noopener,noreferrer') } }),
      account: createFluiddAccount(),
      hostVersion: String(import.meta.env.VERSION ?? ''),
      onState: (state) => { this.dirty = state.dirty === true },
      log: (entry) => consola.debug('[slicer bridge]', entry)
    })
    // Synchronous: the frame hears of a new printer before anything else about it.
    this.stopWatching = watch(
      () => JSON.stringify(readFluiddSelection(this.$store)),
      () => this.host?.refresh(),
      { flush: 'sync' }
    )
    // The look is read a frame after a change, once the new classes apply. setLook sends ui.theme too.
    const sendLook = () => requestAnimationFrame(() => this.host?.bridge.setLook(this.readLook()))
    this.$watch('lookKey', sendLook)
    this.styleObserver = new MutationObserver(sendLook)
    this.styleObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-m3d-style'] })
    this.$watch('density', (density: 'compact' | 'touch') => this.host?.bridge.setDensity(density))
    // One printer.setup a frame, however many of its inputs change at once.
    this.$watch(() => JSON.stringify(this.currentSetup), () => {
      cancelAnimationFrame(this.setupFrame)
      this.setupFrame = requestAnimationFrame(() => this.host?.bridge.setupChanged())
    })
    // library.status whenever sign-in, consent or the preferences change.
    this.$watch(() => JSON.stringify(libraryStatus()), () => this.host?.bridge.libraryStatus(slicerLibraryStatus(showsPromiseWords(this.host.bridge.clientFeatures))))
    this.$watch(() => this.routeQuery.library, () => this.openFromLibrary())
    this.watchFeatures()
  }

  /** The address's query, where "Open in Slice" names the print. */
  get routeQuery (): Record<string, unknown> {
    return { ...(this.$route?.query ?? {}) }
  }

  replaceQuery (query: Record<string, unknown>) {
    this.$router.replace({ query: query as Route['query'] }).catch(() => {})
  }

  /**
   * "Open in Slice" from the Library (?library=<id>, and &version=<n> for an
   * older one): once the slicer is welcomed, library.open, and the address
   * drops it, so a reload doesn't open it over the person's changes. A
   * slicer that predates the Library is told nothing, and the person is.
   */
  openFromLibrary () {
    const query = this.routeQuery
    const item = query.library
    const bridge = this.host?.bridge
    if (typeof item !== 'string' || !item || !bridge?.connected || !this.ready) return
    if (bridge.clientFeatures.includes('library')) {
      const version = Number(query.version)
      bridge.libraryOpen({ item, version: Number.isInteger(version) && version > 0 ? version : null })
    } else {
      EventBus.$emit('This slicer can\'t open prints from your Library yet.', { type: 'warning', timeout: 6000 })
    }
    delete query.library
    delete query.version
    this.replaceQuery(query)
  }

  /**
   * The slicer's material drawer changed what's loaded (printer.material):
   * the printer keeps it, as when Overview or Control set it, so the panel,
   * these pages and the live M1 agree. The material only while nothing
   * prints (the print was sliced for what's loaded); its colour any time.
   */
  takeMaterial (material: PrinterMaterial) {
    const choice = this.materialChoices.find(c => c.name.trim().toUpperCase() === material.material.trim().toUpperCase())
    // An automatic drawer update must never replace a live print's spool metadata.
    if (!choice || (this.hasFilamentRecord && (this.printerPrinting || this.printerPaused))) return
    const newMaterial = !this.printerPrinting && !this.printerPaused && choice.name !== this.loadedMaterial?.name
    const newColour = !!material.colour && material.colour.toUpperCase() !== this.loadedColour
    if (this.hasFilamentRecord) {
      // One MUON_SET_FILAMENT with both, SOURCE=file: two in a row would each read the other's old value.
      if (newMaterial || newColour) this.setFilament({ material: newMaterial ? choice.name : undefined, colour: newColour ? material.colour : undefined }, 'file')
      return
    }
    if (newMaterial) this.setLoadedMaterial(choice)
    if (newColour) this.setLoadedColour(material.colour!)
  }

  /**
   * Open Slice on a dropped or picked model (KAN-2191): once the slicer is
   * welcomed, the held files go to it (models.open) and are let go, so a
   * reload doesn't add them again. A slicer that predates models.open, or
   * none that said hello, is sent nothing, and the person is told to use its
   * Add model. `giveUp`: no slicer is coming (none here, another printer's
   * page, or none welcomed within HELD_MODELS_WAIT_MS): they are let go now,
   * with that message, never left for a later visit to add unasked.
   * Ones with a filament and Auto go by `prepare`; an older slicer only opens
   * them, and the person is told to press Slice.
   */
  async openHeldModels (giveUp = false) {
    const names = heldModels().map(f => f.name)
    if (!names.length) return
    if (!giveUp && (this.closed || !this.ready)) return
    const how = heldPreparation()
    const result = await handOverModels(this.host?.bridge, giveUp || this.featuresSettled, this.prepare)
    if (result !== 'none') window.clearTimeout(this.heldTimer)
    if (result === 'sent-plain' && how) EventBus.$emit(sliceYourselfText(names, how.filament, how.auto), { type: 'primary', timeout: 10000 })
    if (typeof result === 'object') EventBus.$emit(result.problem, { type: 'warning', timeout: 10000 })
    if (result === 'not-taken') EventBus.$emit(addModelText(names), { type: 'warning', timeout: 10000 })
  }

  /** Models that come with a filament, and Auto slice when it was pressed (KAN-12617): the slicer's own file message. */
  prepare (open: ModelsOpen, how: Preparation): Promise<boolean> {
    const frame = (this.$refs.frame as HTMLIFrameElement | undefined)?.contentWindow
    return frame && this.url ? sendPrepared({ frame, origin: this.url.origin }, open, how) : Promise.resolve(false)
  }

  /** The slicer's hello was welcomed, or it never will be: no models.open is coming. */
  featuresSettled = false

  /** Once the slicer's hello is welcomed, whether it draws itself as a part of the page; then it shows. */
  watchFeatures (tries = 120) {
    if (this.closed || !this.host) return
    const features = this.host.bridge.clientFeatures
    if (features.length || tries <= 0) {
      this.partOfPage = features.includes('ui.look')
      if (this.host.bridge.connected) noteSlicerFeatures(features)
      this.featuresSettled = true
      this.showWhenPainted()
      return
    }
    setTimeout(() => this.watchFeatures(tries - 1), 250)
  }

  /** Two frames after the welcome, the slicer has drawn in the look it was given. */
  showWhenPainted () {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      this.ready = true
      this.openFromLibrary()
      this.openHeldModels()
    }))
  }

  /** The frame's page has loaded: a slicer that hasn't said hello within 3 s shows anyway (an older one never will). */
  onFrameLoad () {
    window.clearTimeout(this.readyTimer)
    this.readyTimer = window.setTimeout(() => { this.ready = true }, 3000)
  }

  beforeDestroy () {
    this.closed = true
    this.stopSignIn?.()
    window.clearTimeout(this.readyTimer)
    window.removeEventListener('beforeunload', this.handleBeforeUnload)
    EventBus.bus.$off('models-held', this.handleModelsHeld)
    window.clearTimeout(this.heldTimer)
    // Left before the slicer took them: let them go, never for a later visit to add.
    this.openHeldModels(true)
    this.stopWatching?.()
    this.styleObserver?.disconnect()
    cancelAnimationFrame(this.setupFrame)
    this.dialog?.reject(new Error('The slicer closed'))
    this.dialog = null
    const openMany = this.manyDialog
    this.manyDialog = null
    openMany?.cleanup()
    openMany?.reject(cancelledError())
    this.manySendDeps?.dispose()
    this.manySendDeps = null
    this.host?.close()
    this.host = null
  }

  async beforeRouteLeave (to: Route, from: Route, next: NavigationGuardNext) {
    if (!this.dirty || this.signInLeaving) return next()
    const leave = await this.$confirm(this.$tc('app.slicer.leave.text'), {
      title: this.$tc('app.slicer.leave.title'),
      buttonTrueText: this.$tc('app.slicer.leave.leave'),
      buttonFalseText: this.$tc('app.slicer.leave.stay'),
      danger: true
    })
    if (leave === true) next()
    else next(false)
  }

  handleBeforeUnload (event: BeforeUnloadEvent) {
    if (!this.dirty || this.signInLeaving) return
    event.preventDefault()
    event.returnValue = ''
  }

  /**
   * Asks the network printer at an API address its identity through Fluidd's
   * own client, so with its sign-in, and reads every status here: a refusal
   * shows no toast and never signs Fluidd out.
   */
  identityFetcher () {
    return (apiUrl: string): Promise<unknown> =>
      this.$httpClient.get('/server/muon/identity', { baseURL: apiUrl, responseType: 'json', validateStatus: () => true })
        .then(r => r.status === 200 ? r.data : Promise.reject(new Error(String(r.status))))
  }

  /** Fluidd's dialog for one print.request; one at a time. */
  confirm (request: ConfirmRequest): Promise<ConfirmAnswer> {
    if (this.dialog || this.manyDialog) return Promise.reject(printerError('busy', 'Another print is waiting for its confirmation'))
    if (request.signal.aborted) return Promise.reject(new Error('The request ended'))
    return new Promise<ConfirmAnswer>((resolve, reject) => {
      const open: OpenDialog = { request, resolve, reject }
      const onAbort = () => {
        if (this.dialog !== open) return
        this.dialog = null
        reject(new Error('The request ended'))
      }
      request.signal.addEventListener('abort', onAbort, { once: true })
      this.dialog = open
      this.dialogMaterial = null
      this.readFileMaterial(open)
    })
  }

  /**
   * What the file being confirmed was sliced for, for the material check. It
   * is asked of the printer each time: the slicer has just uploaded the file,
   * maybe over one of the same name, and what this page keeps can still be
   * the old one's. The printer may take a moment to read it, so it is asked
   * again for a few seconds. Never known: "Check by eye".
   */
  async readFileMaterial (open: OpenDialog) {
    for (let tries = 0; tries < FILE_MATERIAL_TRIES; tries++) {
      let meta: Parameters<typeof wantsColourFrom>[0] & { filament_type?: string } | undefined
      try {
        const answer = await this.$httpClient.get('/server/files/metadata', { params: { filename: open.request.paths[0] }, validateStatus: () => true })
        if (answer.status === 200) meta = answer.data?.result
      } catch { /* Not reached: asked again. */ }
      if (this.dialog !== open || this.closed) return
      const material = wantsFrom(meta)
      if (material) {
        this.dialogMaterial = { material, colour: wantsColourFrom(meta) }
        return
      }
      await new Promise(resolve => setTimeout(resolve, FILE_MATERIAL_RETRY_MS))
      if (this.dialog !== open || this.closed) return
    }
  }

  handleAnswer (answer: ConfirmAnswer) {
    const open = this.dialog
    if (!open) return
    this.dialog = null
    open.resolve(answer)
  }

  /** Fluidd's multi-printer dialog for print.many; one at a time. */
  printMany (params: ManyPrintParams, progress: (step: ManyProgress) => void, signal: AbortSignal): Promise<ManyResult> {
    if (this.manyDialog || this.dialog) return Promise.reject(printerError('busy', 'Another print dialog is already open'))
    if (signal.aborted) return Promise.reject(cancelledError())
    return new Promise<ManyResult>((resolve, reject) => {
      const onAbort = () => {
        if (this.manyDialog !== open) return
        this.manyDialog = null
        reject(cancelledError())
      }
      const cleanup = () => {
        signal.removeEventListener('abort', onAbort)
      }
      const open: OpenManyDialog = { params, progress, resolve, reject, cleanup }
      signal.addEventListener('abort', onAbort, { once: true })
      this.manyDialog = open
    })
  }

  handleManyProgress (step: ManyProgress) {
    this.manyDialog?.progress(step)
  }

  handleManyDone (result: ManyResult) {
    const open = this.manyDialog
    if (!open) return
    this.manyDialog = null
    open.cleanup()
    open.resolve(result)
  }

  handleManyCancel () {
    const open = this.manyDialog
    if (!open) return
    this.manyDialog = null
    open.cleanup()
    open.reject(cancelledError())
  }
}
</script>

<style lang="scss" scoped>
  // The page under the bar (App.vue fullPage): the frame fills it.
  .slice-view {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
  }

  .slice-view__frame {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
    background: var(--v-background-base, transparent);
  }

  // A slicer drawn as a part of the page: the page's own ground shows through.
  .slice-view--part .slice-view__frame {
    background: transparent;
  }

  // Hidden, not removed: the slicer loads and says hello behind the page's own "Opening".
  .slice-view__frame--waiting {
    visibility: hidden;
  }

  .slice-view__missing {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    height: 100%;
    padding: 24px;
    text-align: center;

    span:not(.slice-view__icon) {
      max-width: 420px;
      color: var(--m3d-text-muted);
    }
  }

  .slice-view__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: var(--m3d-fill);
    color: var(--m3d-text-muted);
  }

  .slice-view__opening {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .slice-view__spinner {
    width: 28px;
    height: 28px;
    border: 3px solid var(--m3d-border);
    border-top-color: var(--m3d-accent);
    border-radius: 50%;
    animation: slice-opening 0.9s linear infinite;
  }

  @keyframes slice-opening {
    to { transform: rotate(360deg); }
  }

  :root.m3d-reduced-motion {
    .slice-view__spinner {
      animation: none;
    }
  }
</style>
