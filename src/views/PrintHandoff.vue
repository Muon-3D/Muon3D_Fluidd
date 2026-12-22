<template>
  <div
    class="library"
    data-tid="print-handoff"
  >
    <header class="library__head">
      <div class="library__titles">
        <h1>Print from Library</h1><p>Check the file and printer before sending it.</p>
      </div>
    </header>
    <section
      v-if="!signedIn"
      class="lib-empty lib-surface"
    >
      <h2>Sign in to continue</h2><p>Your Library and printers belong to your Muon3D account.</p>
      <button
        class="lib-btn lib-btn--pri"
        @click="accountDialog = true"
      >
        Sign in
      </button>
    </section>
    <section
      v-else-if="error"
      class="lib-empty lib-surface"
    >
      <h2>That print couldn't be opened</h2><p role="alert">
        {{ error }}
      </p>
    </section>
    <section
      v-else-if="!item"
      class="lib-empty lib-surface"
    >
      <p>Reading the print and its version…</p>
    </section>
    <section
      v-else-if="!setup"
      class="lib-empty lib-surface"
      data-tid="handoff-needs-slicing"
    >
      <h2>This print needs slicing first</h2>
      <a
        class="lib-btn lib-btn--pri"
        :href="sliceUrl"
      >Open in Slice</a>
    </section>
    <section
      v-else
      class="lib-surface handoff"
    >
      <h2>{{ fileName }}</h2>
      <label
        v-if="outputs.length > 1"
        class="handoff__label"
      >
        <span>G-code output</span>
        <span class="lib-field">
          <select
            :value="setup && setup.file_id"
            :disabled="busy || startAttempted"
            @change="chooseOutput"
          >
            <option
              v-for="file in outputs"
              :key="file.id"
              :value="file.id"
            >{{ file.name || (file.setup && file.setup.material) || file.id }}</option>
          </select>
        </span>
      </label>
      <p v-if="facts">
        {{ facts }}
      </p>
      <label class="handoff__label">
        <span>Printer</span>
        <span class="lib-field">
          <select
            v-model="chosen"
            :disabled="busy"
            data-tid="handoff-printer"
          >
            <option
              value=""
              disabled
            >Choose a printer</option>
            <option
              v-for="row in rows"
              :key="row.id"
              :value="row.id"
            >{{ row.name }} — {{ row.status || row.detail }}</option>
          </select>
        </span>
      </label>
      <p
        v-for="warning in warnings"
        :key="warning"
        class="library__warn"
      >
        {{ warning }}
      </p>
      <p
        v-if="step"
        role="status"
      >
        {{ step }}
      </p><p
        v-if="actionError"
        role="alert"
        class="m3-dlg__error"
      >
        {{ actionError }}
      </p>
      <button
        v-if="selected && !selected.active"
        class="lib-btn lib-btn--pri"
        data-tid="handoff-open-printer"
        :disabled="busy"
        @click="openSelected"
      >
        Open {{ selected.name }}
      </button>
      <button
        v-else-if="!uploadedPath"
        class="lib-btn lib-btn--pri"
        :disabled="!canUpload || busy"
        @click="upload"
      >
        Confirm and upload
      </button>
      <template v-else>
        <p v-if="!started && !startAttempted">
          {{ fileName }} is on {{ selected && selected.name }} and waiting for checks.
        </p>
        <details
          v-if="reviews && !startAttempted"
          open
        >
          <summary>Pre-print checks</summary>
          <ul>
            <li
              v-for="check in reviews.checks"
              :key="check.id"
            >
              <strong>{{ check.label }}</strong> {{ check.evidence }} {{ check.fix }}
              <label v-if="check.state === 'confirm' && check.id !== 'plate'">
                <input
                  type="checkbox"
                  :checked="confirmations[check.id] === check.evidence"
                  @change="confirmCheck(check, $event)"
                >
                Confirm
              </label>
            </li>
          </ul>
        </details>
        <button
          v-if="!startAttempted"
          class="lib-btn"
          :disabled="busy"
          type="button"
          @click="checkPrinter"
        >
          Refresh checks
        </button>
        <router-link
          v-if="started && viewPath"
          class="lib-btn lib-btn--pri"
          :to="viewPath"
        >
          View in Control
        </router-link>
        <p
          v-if="selected && !selected.active"
          class="library__warn"
          data-tid="handoff-not-here"
        >
          This page is on another printer. Open {{ selected.name }} to start the print there.
        </p>
        <button
          v-if="!startAttempted"
          class="lib-btn lib-btn--pri"
          :disabled="busy || !canStart"
          data-tid="handoff-start"
          @click="start"
        >
          Start print
        </button>
      </template>
    </section>
    <cloud-account-dialog
      v-if="accountDialog"
      v-model="accountDialog"
    />
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import PrinterRowsMixin from '@/mixins/printer-rows'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { describeLibraryError, type ItemSetup, type LibraryItem, type VersionFile } from '@/services/library/api'
import { libraryClient } from '@/services/library/store'
import { defaultPrintTarget, handoffWarnings } from '@/services/library/handoff'
import { fetchGcode, downloadSharedGcode, gcodeFileName, uploadGcode, activePrinterFacts, printingNow, START_ANSWER_MS, type StoredFileFacts, type GcodeDownload } from '@/services/library/print-on'
import { fitText, setupFit } from '@/services/library/fit'
import { httpClientActions } from '@/api/httpClientActions'
import { rememberLibraryFile } from '@/services/library/runs'
import { printerPath } from '@/services/printer-pages'
import { firstUnchecked, prePrintRequirements, type PrePrintCheck } from '@/services/slicer-bridge/vendor/printer-client/check/prePrint'
import { createSelectedRoute } from '@/services/print-many/route'
import { observedStart } from '@/services/print-many/send'
import { printReviewProblem, reviewOnRoute, type PrePrintApproval, type PrePrintReview } from '@/services/print-many/pre-print'
import { queueLibraryPrint, removeLibraryPrint } from '@/services/library/print-queue'
import { watchControlPath } from '@/services/control/print-watch'
import { preprintFor } from '@/services/jobs/preprint'
import { plateNoticeFor } from '@/services/plate/ask'
import '@/scss/muon3d-library.scss'

@Component({ components: { CloudAccountDialog } })
export default class PrintHandoff extends Mixins(PrinterRowsMixin) {
  item: Pick<LibraryItem, 'id' | 'name' | 'setups' | 'version'> | null = null
  setup: ItemSetup | null = null
  outputs: VersionFile[] = []
  legacyGcode: GcodeDownload | null = null
  /** The file's listed size, SHA-256 and encoding (of the stored bytes), which the downloaded bytes must match. */
  expected: StoredFileFacts | null = null
  chosen = ''
  uploadedPath = ''
  uploadedPrinterId = ''
  bytes: Uint8Array | null = null
  /** SHA-256 of the downloaded G-code as stored, which run reporting sends. */
  storedSha256 = ''
  accountDialog = false
  busy = false
  error = ''
  actionError = ''
  step = ''
  private loadEpoch = 0
  reviews: PrePrintReview | null = null
  confirmations: PrePrintApproval['confirmations'] = {}
  started = false
  startAttempted = false

  get ownerId () { return cloudState.account?.id ?? null }

  get signedIn () { return cloudState.account !== null }
  get itemId () { return typeof this.$route.query.library === 'string' ? this.$route.query.library : '' }
  get publicationId () { return typeof this.$route.query.publication === 'string' ? this.$route.query.publication : '' }
  get isPublic () { return !!this.publicationId }
  get requestedVersion () {
    const raw = this.$route.query.version
    if (typeof raw !== 'string' || !/^[1-9][0-9]*$/.test(raw)) return null
    const n = Number(raw)
    return Number.isSafeInteger(n) ? n : null
  }

  get version () { return this.requestedVersion ?? this.item?.version ?? null }
  get selected () { return this.rows.find(row => row.id === this.chosen) ?? null }
  get fileName () { return this.item ? gcodeFileName(this.item) : '' }
  get warnings () { return handoffWarnings(this.selected, this.setup) }
  // The upload helper uses Fluidd's active HTTP client; it cannot address a row explicitly.
  get canUpload () { return !!this.selected && this.selected.active && this.selected.fit.kind === 'ready' && this.selected.action === 'print' }
  // Start goes to the printer Fluidd is on, so it must be the one chosen: never another printer's file.
  get canStart () {
    return !!this.ownerId && !this.startAttempted && !!this.selected && this.selected.active &&
      this.uploadedPrinterId === this.selected.id && !!this.uploadedPath && !printingNow(this.$store) &&
      !!this.reviews && !firstUnchecked(this.reviews.checks.filter(check => check.id !== 'plate'), this.confirmations)
  }

  get viewPath () {
    return this.selected
      ? watchControlPath(this.selected.slug, this.item && !this.isPublic && this.version
        ? { item: this.item.id, version: this.version }
        : null)
      : null
  }

  get queueKey () {
    return JSON.stringify([this.ownerId, this.item?.id, this.version, this.setup?.file_id, this.chosen])
  }

  markQueued () {
    const target = this.selected
    if (!this.item || !this.setup || !target || !this.ownerId || this.startAttempted) return
    const query = new URLSearchParams({ file: this.setup.file_id, printer: target.id })
    query.set(this.isPublic ? 'publication' : 'library', this.item.id)
    if (this.version) query.set('version', String(this.version))
    queueLibraryPrint({ key: this.queueKey, title: this.item.name, printer: target.name, route: printerPath(target.slug, 'print') + '?' + query })
  }

  chooseOutput (event: Event) {
    if (!this.item || this.busy || this.startAttempted) return
    const file = this.outputs.find(output => output.id === (event.target as HTMLSelectElement).value)
    if (!file?.setup) return
    this.expected = { sha256: file.sha256, size_bytes: file.size_bytes, encoding: file.encoding }
    this.setup = { ...file.setup, file_id: file.id, print_seconds: file.print_seconds ?? null, filament_g: file.filament_g ?? null }
    this.item = { ...this.item, setups: [this.setup] }
    this.uploadedPath = ''
    this.uploadedPrinterId = ''
    this.bytes = null
    this.reviews = null
    this.confirmations = {}
    this.markQueued()
  }

  confirmCheck (check: PrePrintCheck, event: Event) {
    this.confirmations = { ...this.confirmations, [check.id]: (event.target as HTMLInputElement).checked ? check.evidence : undefined }
  }

  routeFor (id: string) {
    const owner = this.ownerId
    return createSelectedRoute(this.$httpClient, { isSelected: () => !!owner && this.ownerId === owner && this.selected?.id === id && this.selected.active })
  }

  async refreshChecks () {
    const selected = this.selected
    if (!selected?.active || !this.bytes || selected.id !== this.uploadedPrinterId) return
    const route = this.routeFor(selected.id)
    const epoch = this.loadEpoch
    const path = this.uploadedPath
    const preview = await reviewOnRoute(route, { name: this.fileName, bytes: this.bytes, checksum: this.storedSha256, intent: 'print' })
    if (epoch !== this.loadEpoch || this.selected?.id !== selected.id || this.uploadedPath !== path) return
    this.reviews = preview
    this.confirmations = {}
  }

  async checkPrinter () {
    if (this.busy) return
    this.busy = true
    this.actionError = ''
    try {
      await this.refreshChecks()
    } catch {
      this.reviews = null
      this.actionError = 'Could not read the printer setup. Reconnect and refresh checks.'
    } finally {
      this.busy = false
    }
  }

  get facts () { return this.setup ? [this.setup.print_seconds ? `${Math.round(this.setup.print_seconds / 60)} min` : '', this.setup.filament_g ? `${this.setup.filament_g} g` : ''].filter(Boolean).join(' · ') : '' }
  get sliceUrl () { return `/slice?library=${encodeURIComponent(this.itemId)}${this.version ? `&version=${this.version}` : ''}` }

  @Watch('ownerId', { immediate: true })
  @Watch('$route.fullPath')
  async load () {
    const epoch = ++this.loadEpoch
    this.item = null
    this.setup = null
    this.outputs = []
    this.legacyGcode = null
    this.error = ''
    this.uploadedPath = ''
    this.uploadedPrinterId = ''
    this.bytes = null
    this.reviews = null
    this.confirmations = {}
    this.started = false
    this.startAttempted = false
    const requestedVersion = this.requestedVersion
    // A shared print's address with no version or file (the site always sends both): its own page, where the print is read and Print on… is chosen.
    if (this.publicationId && (!requestedVersion || typeof this.$route.query.file !== 'string' || !this.$route.query.file)) {
      this.$router.replace({ path: '/library', query: { view: 'discover', print: this.publicationId, do: 'print' } }).catch(() => {})
      return
    }
    if (!this.signedIn || (!this.itemId && !this.publicationId)) return
    if (this.itemId && this.publicationId) {
      this.error = 'Choose either a Library item or a public print.'
      return
    }
    if (this.$route.query.version !== undefined && !requestedVersion) {
      this.error = 'That Library version is invalid.'
      return
    }
    try {
      const client = libraryClient()
      const requested = typeof this.$route.query.file === 'string' ? this.$route.query.file : null
      if (this.publicationId) {
        if (!requested) throw new Error('That public print does not identify a G-code file.')
        const publication = await client.publicPublication(this.publicationId)
        if (epoch !== this.loadEpoch) return
        if (publication.version !== requestedVersion) throw new Error('That public version is no longer available.')
        const file = publication.files.find(f => f.role === 'gcode' && f.id === requested)
        if (!file) throw new Error('That G-code file is not in this public print.')
        if (!file.sha256) throw new Error('That public print does not list a checksum for its G-code.')
        this.expected = { sha256: file.sha256, size_bytes: file.size_bytes, encoding: file.encoding }
        this.item = { id: this.publicationId, name: publication.title, setups: file.setup ? [{ ...file.setup, file_id: file.id, print_seconds: file.print_seconds ?? null, filament_g: file.filament_g ?? null }] : [] }
      } else {
        const [item, answer] = await Promise.all([client.item(this.itemId), client.versions(this.itemId)])
        if (epoch !== this.loadEpoch) return
        const version = answer.versions.find(v => v.number === (requestedVersion ?? item.version))
        if (version) {
          this.outputs = version.files.filter(file => file.role === 'gcode' && !!file.setup)
          const file = this.outputs.find(f => !requested || f.id === requested)
          if (requested && !file) throw new Error('That G-code file is not in this Library version.')
          this.expected = file ? { sha256: file.sha256, size_bytes: file.size_bytes, encoding: file.encoding } : null
          this.item = { id: item.id, name: item.name, version: version.number, setups: file?.setup ? [{ ...file.setup, file_id: file.id, print_seconds: file.print_seconds ?? null, filament_g: file.filament_g ?? null }] : [] }
        } else if (!requestedVersion && (!requested || requested === 'legacy') && item.format === 'gcode' && client.owner) {
          const owner = client.owner
          const opened = await owner.run(() => owner.client.openById(item.id, { accepts: file => file.role === 'gcode' }))
          if (epoch !== this.loadEpoch) return
          const needed = await prePrintRequirements(opened.bytes)
          if (epoch !== this.loadEpoch) return
          const tail = new TextDecoder().decode(opened.bytes.subarray(Math.max(0, opened.bytes.length - 512 * 1024)))
          const model = /^;\s*printer_model\s*=\s*([^\r\n]+)$/m.exec(tail)?.[1].trim()
          if (!needed.material || !needed.nozzleMm || !model) throw new Error('This G-code is missing printer setup data. Save a slice with its setup and try that file.')
          this.legacyGcode = { bytes: opened.bytes, stored_sha256: opened.item.sha256 }
          this.item = {
            ...item,
            setups: [{
              file_id: 'legacy',
              printer_model: model,
              material: needed.material,
              nozzle_mm: needed.nozzleMm,
              filament_g: needed.grams,
              print_seconds: null
            }]
          }
        } else {
          if (requestedVersion || requested) throw new Error('That version is no longer in your Library.')
          this.item = item
          return
        }
      }
      this.setup = this.item?.setups?.[0] ?? null
      // Upload state is trusted only when produced by this component. URL values must never arm Start.
      this.uploadedPath = ''
      this.uploadedPrinterId = ''
      await this.$nextTick()
      const requestedPrinter = typeof this.$route.query.printer === 'string' ? this.$route.query.printer : ''
      if (epoch !== this.loadEpoch) return
      this.chosen = this.rows.find(row => row.id === requestedPrinter)?.id ?? defaultPrintTarget(this.rows)?.id ?? ''
      this.markQueued()
    } catch (error) { if (epoch === this.loadEpoch) this.error = describeLibraryError(error) }
  }

  @Watch('chosen')
  chosenChanged (next: string, previous: string) {
    if (previous && next !== previous) {
      this.uploadedPath = ''
      this.uploadedPrinterId = ''
      this.bytes = null
      this.storedSha256 = ''
      this.reviews = null
      this.confirmations = {}
      this.started = false
      this.startAttempted = false
    }
    this.markQueued()
  }

  openSelected () {
    if (!this.selected || this.selected.active || this.busy) return
    this.$router.push({
      path: printerPath(this.selected.slug, 'print'),
      query: { ...(this.isPublic ? { publication: this.publicationId, file: this.setup?.file_id ?? '' } : { library: this.itemId, file: this.setup?.file_id ?? '' }), ...(this.version ? { version: String(this.version) } : {}), printer: this.selected.id }
    }).catch(() => {})
  }

  /** What a run of this upload reports: the stored-bytes hash, and the print it came from (own item and version, or the share). */
  rememberRun () {
    if (!this.item) return
    rememberLibraryFile(this.uploadedPath, {
      ...(this.storedSha256 ? { gcode_sha256: this.storedSha256 } : {}),
      ...(this.isPublic ? { publication_id: this.publicationId } : this.version ? { item_id: this.item.id, version: this.version } : {})
    })
  }

  async upload () {
    if (!this.item || !this.setup || !this.selected || !this.canUpload) return
    const epoch = this.loadEpoch
    const target = this.selected
    this.busy = true; this.actionError = ''
    try {
      this.step = 'Downloading the G-code…'
      if (this.isPublic && !this.expected) throw new Error('That public print does not list its G-code, so it cannot be checked.')
      const downloaded = this.isPublic
        ? await downloadSharedGcode(this.publicationId, this.setup.file_id, this.expected as StoredFileFacts)
        : this.legacyGcode ?? await fetchGcode(this.item, this.setup, this.expected ?? undefined)
      if (epoch !== this.loadEpoch || this.selected?.id !== target.id || !this.selected.active) return
      this.bytes = downloaded.bytes; this.storedSha256 = downloaded.stored_sha256
      if (printingNow(this.$store)) throw new Error(`${target.name} is still printing. The item is waiting in your Library print queue.`)
      const fit = setupFit(this.setup, activePrinterFacts(this.$store, this.modelOf(this.selected.id)))
      if (fit.kind !== 'ready') throw new Error(fitText(fit).label)
      this.step = 'Uploading to the printer…'
      const path = await uploadGcode(this.$store, this.fileName, this.bytes)
      if (epoch !== this.loadEpoch || this.selected?.id !== target.id || !this.selected.active) return
      this.uploadedPath = path
      this.uploadedPrinterId = target.id
      this.rememberRun()
      await this.refreshChecks()
    } catch (error) { this.actionError = error instanceof Error ? error.message : String(error) } finally { this.busy = false; this.step = '' }
  }

  async start () {
    if (!this.uploadedPath || !this.selected || !this.item || !this.canStart || !this.bytes || !this.reviews) return
    const epoch = this.loadEpoch
    const target = this.selected
    const path = this.uploadedPath
    const selectedQueueKey = this.queueKey
    const route = this.routeFor(target.id)
    const job = { name: this.fileName, bytes: this.bytes, checksum: this.storedSha256, intent: 'print' as const }
    const plate = this.reviews.checks.find(check => check.id === 'plate')
    if (!plate) return
    const approval: PrePrintApproval = {
      target: target.id,
      checksum: this.storedSha256,
      route: this.reviews.route,
      spoolId: this.reviews.spoolId,
      confirmations: { ...this.confirmations, plate: plate.evidence }
    }
    this.busy = true; this.actionError = ''
    try {
      const preprint = await preprintFor(this, path)
      const ok = await this.$confirm('', { buttonTrueText: 'Start print', width: 620, preprint, plateNotice: plateNoticeFor(this.$store.state) })
      if (!ok || epoch !== this.loadEpoch || !this.canStart || this.uploadedPath !== path || this.selected?.id !== target.id) return
      const review = await reviewOnRoute(route, job)
      if (epoch !== this.loadEpoch || !this.canStart || this.uploadedPath !== path || this.selected?.id !== target.id) return
      const problem = printReviewProblem(review, approval)
      if (problem) {
        this.reviews = review
        this.confirmations = {}
        this.actionError = problem
        return
      }
      this.rememberRun()
      this.startAttempted = true
      await httpClientActions.post('/printer/print/start', { filename: path }, { timeout: START_ANSWER_MS })
      const started = await observedStart(route, path)
      if (epoch !== this.loadEpoch || this.selected?.id !== target.id) return
      this.started = started
      if (started) removeLibraryPrint(selectedQueueKey)
      else this.actionError = 'The printer did not confirm this start. Open its live view before sending anything again.'
    } catch (error) { this.actionError = error instanceof Error ? error.message : String(error) } finally { this.busy = false }
  }
}
</script>

<style lang="scss" scoped>
  .library {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 720px;
    margin: 0 auto;
    padding: 6px 12px 40px;
    color: var(--m3d-text);
  }

  .library__head {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 16px;
  }

  .library__titles {
    display: flex;
    flex-direction: column;
    gap: 6px;

    h1 {
      margin: 0;
      font-family: var(--m3d-font-display);
      font-size: 30px;
      font-weight: 400;
      letter-spacing: 0.01em;
      line-height: 1.1;
    }

    p {
      margin: 0;
      color: var(--m3d-text-muted);
      font-size: 14px;
    }
  }

  .handoff {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding: 24px;

    h2,
    p {
      margin: 0;
    }

    h2 {
      font-size: 20px;
      overflow-wrap: anywhere;
    }

    p {
      font-size: 14px;
      color: var(--m3d-text-muted);
    }

    .library__warn {
      color: var(--m3d-warning);
    }

    .m3-dlg__error {
      color: var(--m3d-danger);
    }
  }

  .handoff__label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    font-size: 13px;
    color: var(--m3d-text-muted);

    .lib-field {
      color: var(--m3d-text);
    }

    select {
      width: 100%;
      min-width: 0;
      color: var(--m3d-text);
      text-overflow: ellipsis;
    }

    option {
      color: initial;
    }
  }
</style>
