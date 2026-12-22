<template>
  <m3-dialog
    ref="dialog"
    :value="dialogOpen"
    label-id="print-many-title"
    close-test="print-many-close"
    :close-label="$t('app.general.btn.close').toString()"
    :focus-title="false"
    max-width="960"
    content-class="print-many-dialog"
    data-tid="print-many-dialog"
    @close="handleClose"
  >
    <template #title>
      {{ title }}
    </template>

    <div
      class="print-many"
      :class="{ 'print-many--phone': isMobileViewport }"
    >
      <!-- File name and slice summary -->
      <div
        v-if="current"
        class="m3-dlg__panel pm__summary"
        data-tid="print-many-summary-panel"
      >
        <div class="pm__file-row">
          <span
            class="pm__file"
            data-tid="print-many-file"
          >{{ current.name }}</span>
          <span
            v-if="summaryLine"
            class="pm__facts"
            data-tid="print-many-summary"
          >{{ summaryLine }}</span>
        </div>

        <div
          v-if="stage === 'pick'"
          class="seg pm__intent"
          role="radiogroup"
          :aria-label="$t('app.slicer.many.intent_label').toString()"
          data-tid="print-many-intent"
        >
          <button
            v-for="(opt, index) in intentOptions"
            :key="opt.id"
            ref="intentButtons"
            type="button"
            role="radio"
            :aria-checked="intent === opt.id ? 'true' : 'false'"
            :tabindex="intent === opt.id ? 0 : -1"
            :class="{ on: intent === opt.id }"
            :data-tid="`intent-${opt.id}`"
            @click="setIntent(opt.id)"
            @keydown="onIntentKeydown($event, index)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <!-- Picker stage -->
      <template v-if="stage === 'pick'">
        <!-- Empty state: no printers at all -->
        <div
          v-if="!hasAnyPrinters"
          class="pm__empty"
          data-tid="print-many-empty"
        >
          <span class="pm__empty-icon">
            <frame-icon name="printer" />
          </span>
          <b>{{ $t('app.slicer.many.empty_title') }}</b>
          <span class="pm__empty-text">{{ $t('app.slicer.many.empty_body') }}</span>
          <div class="pm__empty-actions">
            <button
              type="button"
              class="cbtn cbtn--primary"
              data-tid="print-many-add-printer"
              @click="goToPrinters"
            >
              {{ $t('app.slicer.many.add_printer') }}
            </button>
            <button
              v-if="!account"
              type="button"
              class="cbtn"
              data-tid="print-many-sign-in"
              @click="accountDialog = true"
            >
              {{ $t('app.slicer.many.sign_in_prompt') }}
            </button>
          </div>
        </div>

        <template v-else>
          <!-- Toolbar: Select all ready + count -->
          <div
            class="pm__toolbar"
            data-tid="print-many-toolbar"
          >
            <button
              type="button"
              class="btn btn--sm"
              :disabled="!readyPickableTiles.length"
              data-tid="select-all-ready"
              @click="toggleSelectAllReady"
            >
              {{ allReadySelected ? $t('app.slicer.many.clear_selection') : $t('app.slicer.many.select_all_ready') }}
            </button>
            <span
              class="pm__count"
              data-tid="selected-count"
            >
              {{ $t('app.slicer.many.selected_count', { n: selectedKeys.length }) }}
            </span>
          </div>

          <div class="pm__grid-wrap">
            <printer-tile-grid
              mode="pick"
              :page="page"
              :selected="selectedKeys"
              :intent="intent"
              variant="card"
              :mobile="isMobileViewport"
              :actions-for="actionsFor"
              :found-actions-for="foundActionsFor"
              :offline-actions-for="offlineActionsFor"
              :connect-steps="connectSteps"
              :opening-key="openingKey"
              :searching="searching"
              :scan-network="scanNetwork"
              :mixed-content-blocked="mixedContentBlocked"
              :mixed-content-note="mixedContentNote"
              :pickability-for="pickabilityFor"
              :warning-for="warningFor"
              @toggle="toggleKey"
              @action="onAction"
              @found-action="onFoundRow"
              @found-cancel="onFoundCancel"
              @offline-action="onOfflineRow"
            />
          </div>

          <!-- Signed out banner: shows this browser's/nearby printers plus sign-in link -->
          <div
            v-if="!account"
            class="pm__signin"
            data-tid="print-many-sign-in-banner"
          >
            <frame-icon name="cloud" />
            <span class="pm__signin-text">{{ $t('app.slicer.many.sign_in_prompt') }}</span>
            <button
              type="button"
              class="btn btn--sm"
              data-tid="print-many-sign-in"
              @click="accountDialog = true"
            >
              {{ $t('app.slicer.many.sign_in') }}
            </button>
          </div>

          <section
            v-if="intent === 'print' && selectedKeys.length"
            aria-label="Pre-print checks"
            data-tid="pre-print-checks"
            class="pm__checks"
          >
            <button
              type="button"
              class="btn btn--sm"
              :disabled="checkingPrinters"
              @click="checkSelectedPrinters"
            >
              Refresh checks
            </button>
            <p
              v-if="checkingPrinters"
              role="status"
            >
              Reading printer setup…
            </p>
            <div
              v-for="tile in reviewedPrinters"
              :key="tile.key"
            >
              <h3>{{ tile.name }}</h3>
              <p
                v-if="reviewErrors[tile.key]"
                role="alert"
              >
                {{ reviewErrors[tile.key] }}
              </p>
              <ul v-if="reviews[tile.key]">
                <li
                  v-for="check in reviews[tile.key].checks"
                  :key="check.id"
                >
                  <strong>{{ check.label }}</strong>
                  <span>{{ check.evidence }}</span>
                  <span v-if="check.fix">{{ check.fix }}</span>
                  <label v-if="check.state === 'confirm' && check.id !== 'plate'">
                    <input
                      type="checkbox"
                      :checked="confirmed(tile.key, check)"
                      @change="confirmCheck(tile.key, check, $event)"
                    >
                    Confirm {{ check.label.toLowerCase() }}
                  </label>
                </li>
              </ul>
            </div>
          </section>

          <!-- Plate check: Print intent only -->
          <plate-check
            v-if="intent === 'print'"
            v-model="plateClear"
            :label="$t('app.slicer.many.plate_clear').toString()"
            data-test="print-many-plate"
            data-tid="print-many-plate"
          />
        </template>
      </template>

      <!-- Results stage: one row per picked printer -->
      <div
        v-else
        class="rows pm__results"
        data-tid="print-many-results"
      >
        <div
          v-for="row in rows"
          :key="row.key"
          class="row pm__result-row"
          :data-tid="`result-row-${row.key}`"
        >
          <span
            class="row__icon"
            :class="rowIconClass(row)"
          >
            <v-progress-circular
              v-if="isRowRunning(row)"
              indeterminate
              size="16"
              width="2"
            />
            <frame-icon
              v-else-if="isRowSuccess(row)"
              name="check"
              small
            />
            <frame-icon
              v-else
              name="printer"
              small
            />
          </span>

          <div class="row__text">
            <span class="row__title">{{ row.name }}</span>
            <span
              class="row__sub"
              :class="rowToneClass(row)"
              role="status"
              aria-live="polite"
              data-tid="result-row-status"
            >{{ rowStatusText(row) }}</span>
          </div>

          <div class="pm__row-actions">
            <router-link
              v-if="!inFlight && watchHref(row)"
              :to="watchHref(row)"
              class="btn btn--sm"
              data-tid="view-in-control"
              @click.native="emitDone"
            >
              View in Control
            </router-link>
            <button
              v-if="isUnconfirmed(row)"
              type="button"
              class="btn btn--sm"
              :disabled="inFlight"
              data-tid="result-open-printer"
              @click="openUnconfirmed(row)"
            >
              {{ $t('app.slicer.many.open_printer', { name: row.name }) }}
            </button>
            <button
              v-if="canRetry(row)"
              type="button"
              class="btn btn--sm"
              :disabled="row.retrying || stage !== 'results'"
              :aria-label="`${$t('app.slicer.many.retry')} ${row.name}`"
              data-tid="result-retry"
              @click="askRetry(row)"
            >
              {{ $t('app.slicer.many.retry') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Retry of a print: the printer is read again and the plate looked at again, since anything may have happened there. -->
      <section
        v-for="row in rowsToRecheck"
        :key="`recheck-${row.key}`"
        class="pm__recheck"
        :aria-label="`Check ${row.name} again`"
        :data-tid="`result-recheck-${row.key}`"
      >
        <h3>Check {{ row.name }} again before printing</h3>
        <p
          v-if="reviewErrors[row.key]"
          role="alert"
        >
          {{ reviewErrors[row.key] }}
        </p>
        <p
          v-else-if="!reviews[row.key]"
          role="status"
        >
          Reading printer setup…
        </p>
        <template v-else>
          <ul>
            <li
              v-for="check in reviews[row.key].checks"
              :key="check.id"
            >
              <strong>{{ check.label }}</strong>
              <span>{{ check.evidence }}</span>
              <span v-if="check.fix">{{ check.fix }}</span>
              <label v-if="check.state === 'confirm' && check.id !== 'plate'">
                <input
                  type="checkbox"
                  :checked="confirmed(row.key, check)"
                  @change="confirmCheck(row.key, check, $event)"
                >
                Confirm {{ check.label.toLowerCase() }}
              </label>
            </li>
          </ul>
          <plate-check
            :value="retryPlate[row.key]"
            :label="$t('app.slicer.many.plate_clear').toString()"
            data-tid="result-recheck-plate"
            @input="setRetryPlate(row.key, $event)"
          />
        </template>
        <button
          type="button"
          class="btn btn--sm"
          :disabled="!retryApproval(row.key)"
          data-tid="result-recheck-print"
          @click="retryRow(row)"
        >
          {{ $tc('app.slicer.many.btn_print', 1, { n: 1 }) }}
        </button>
        <button
          type="button"
          class="btn btn--sm"
          data-tid="result-recheck-again"
          @click="askRetry(row)"
        >
          Check again
        </button>
      </section>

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
        @sign-in="accountDialog = true"
        @choose="onProblemChoice"
        @cancel="cancelMuonLocal"
      />
      <p
        v-if="activationError"
        class="note note--error"
      >
        {{ activationError }}
        <template v-if="activationFallback">
          <a :href="activationFallback">Open the printer's own page</a> instead.
        </template>
      </p>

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
        @pair="pairNearbyPrinter"
      />
    </div>

    <template #actions>
      <template v-if="stage === 'pick'">
        <button
          type="button"
          class="cbtn"
          data-tid="print-many-cancel"
          @click="handleClose"
        >
          {{ $t('app.general.btn.cancel') }}
        </button>
        <button
          type="button"
          class="cbtn cbtn--primary"
          :disabled="!canSend"
          data-tid="print-many-send"
          @click="startSend"
        >
          {{ primaryButtonLabel }}
        </button>
      </template>
      <template v-else>
        <button
          type="button"
          class="cbtn cbtn--primary"
          :disabled="inFlight"
          data-tid="print-many-done"
          @click="finishDone"
        >
          {{ inFlight ? $t('app.slicer.many.sending') : $t('app.slicer.many.done') }}
        </button>
      </template>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import PrintersPageMixin from '@/mixins/printers-page'
import BrowserMixin from '@/mixins/browser'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { cloudState } from '@/services/muon-cloud/state'
import { refreshCloudNearby, refreshKnownPrinters, refreshLanStatus } from '@/services/muon-cloud/discovery'
import { startNearby, stopNearby } from '@/services/muon-ble/nearby'
import { loadForeign } from '@/services/foreign-printers/live'
import { activeSlug, printerHomePath } from '@/services/printer-pages'
import { watchControlPath, watchEntryPath } from '@/services/control/print-watch'
import type { PrinterTile } from '@/services/printers-page/model'
import type { Pickability } from '@/services/printers-page/pick'
import { activePrinterFacts } from '@/services/library/print-on'
import { nozzleText, shortModel } from '@/services/library/format'
import { shortDuration } from '@/util/short-duration'
import { visibleInterval } from '@/util/visible-interval'
import { firstUnchecked, type PrePrintCheck } from '@/services/slicer-bridge/vendor/printer-client/check/prePrint'
import { reviewPrePrint, type PrePrintApproval, type PrePrintReview } from '@/services/print-many/pre-print'
import { watchPresence } from '@/services/muon-cloud/presence-watch'
import {
  sendMany,
  sendOne,
  tilePickability,
  tileWarning,
  toManyPrinterResult,
  toManyProgress,
  type PrintRouteKind,
  type SendDeps,
  type SendJob,
  type SendResult,
  type SendStep,
  type SendTarget,
  type TileLoadedFacts
} from '@/services/print-many'
import {
  LIMITS,
  type ManyIntent,
  type ManyPrintParams,
  type ManyResult
} from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import PlateCheck from '@/components/ui/PlateCheck.vue'
import PrinterTileGrid from '@/components/printers/PrinterTileGrid.vue'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import LinkPrinterDialog from '@/components/muon-cloud/LinkPrinterDialog.vue'
import PrinterRouteProblem from '@/components/muon-cloud/PrinterRouteProblem.vue'
import AccessRequestDialog from '@/components/muon-access/AccessRequestDialog.vue'
import BluetoothSetupDialog from '@/components/muon-ble/BluetoothSetupDialog.vue'

const STATUS_EVERY_MS = 3_000

interface SendRow {
  key: string;
  name: string;
  entry: DirectoryEntry;
  phase: 'waiting' | 'checking' | 'uploading' | 'starting' | 'queuing' | 'done';
  sent: number | null;
  total: number | null;
  result: SendResult | null;
  retrying: boolean;
}

@Component({
  components: {
    M3Dialog,
    PlateCheck,
    PrinterTileGrid,
    CloudAccountDialog,
    LinkPrinterDialog,
    PrinterRouteProblem,
    AccessRequestDialog,
    BluetoothSetupDialog
  }
})
export default class PrintToPrintersDialog extends Mixins(PrintersPageMixin, BrowserMixin) {
  @Prop({ type: Object, default: null })
  readonly request!: ManyPrintParams | null

  @Prop({ type: Object, default: null })
  readonly sendDeps!: SendDeps | null

  /** Last request, kept while the dialog animates closed. */
  shown: ManyPrintParams | null = null
  stage: 'pick' | 'sending' | 'results' = 'pick'
  intent: ManyIntent = 'print'
  selectedKeys: string[] = []
  plateClear = false
  reviews: Record<string, PrePrintReview> = {}
  reviewErrors: Record<string, string> = {}
  confirmations: Record<string, PrePrintApproval['confirmations']> = {}
  approvals: Record<string, PrePrintApproval> = {}
  /** Prints being checked again before a retry, by printer: whether the plate was confirmed clear since. */
  retryPlate: Record<string, boolean> = {}
  reviewAbort: AbortController | null = null
  checkingPrinters = false
  rows: SendRow[] = []
  hiddenWhileFinishing = false
  answered = false
  navigateAfterOpen = false

  sendAbort: AbortController | null = null
  retryControllers: AbortController[] = []
  sendPromise: Promise<void> | null = null
  statusTimer: (() => void) | null = null
  stopPresence: (() => void) | null = null
  sessionId = 0
  bleRetryTail: Promise<void> = Promise.resolve()

  get dialogOpen (): boolean {
    return this.request !== null && !this.hiddenWhileFinishing
  }

  get current (): ManyPrintParams | null {
    return this.request ?? this.shown
  }

  get title (): string {
    switch (this.intent) {
      case 'queue': return this.$t('app.slicer.many.title_queue').toString()
      case 'upload': return this.$t('app.slicer.many.title_upload').toString()
      default: return this.$t('app.slicer.many.title_print').toString()
    }
  }

  get intentOptions (): Array<{ id: ManyIntent, label: string }> {
    const options: Array<{ id: ManyIntent, label: string }> = [
      { id: 'print', label: this.$t('app.slicer.many.intent_print').toString() },
      { id: 'queue', label: this.$t('app.slicer.many.intent_queue').toString() },
      { id: 'upload', label: this.$t('app.slicer.many.intent_upload').toString() }
    ]
    return this.current?.library ? options.filter(option => option.id !== 'queue') : options
  }

  get summaryLine (): string {
    const s = this.current?.summary
    if (!s) return ''
    const parts: string[] = []
    if (typeof s.seconds === 'number' && s.seconds > 0) parts.push(shortDuration(s.seconds))
    if (s.material) parts.push(s.material)
    if (typeof s.nozzleMm === 'number' && s.nozzleMm > 0) parts.push(`${nozzleText(s.nozzleMm)} mm`)
    if (s.printerModel) parts.push(shortModel(s.printerModel))
    return parts.join(' · ')
  }

  get hasAnyPrinters (): boolean {
    return this.page.counts.printers > 0 || this.page.found.length > 0
  }

  /** All non-offline tiles currently shown in the picker, deduplicated by key. */
  get allPickCandidates (): PrinterTile[] {
    const seen = new Set<string>()
    const out: PrinterTile[] = []
    const add = (tile: PrinterTile) => {
      if (seen.has(tile.key)) return
      seen.add(tile.key)
      out.push(tile)
    }
    for (const g of this.page.groups) {
      for (const t of g.tiles) add(t)
    }
    for (const t of this.page.found) add(t)
    for (const t of this.page.other) add(t)
    return out
  }

  get readyPickableTiles (): PrinterTile[] {
    return this.allPickCandidates.filter(t => t.state === 'ready' && this.pickabilityFor(t).ok)
  }

  get allReadySelected (): boolean {
    if (!this.readyPickableTiles.length) return false
    const set = new Set(this.selectedKeys)
    return this.readyPickableTiles.every(t => set.has(t.key))
  }

  get canSend (): boolean {
    if (!this.request || !this.selectedKeys.length) return false
    if (this.intent === 'print') {
      if (this.checkingPrinters || !this.plateClear) return false
      return this.selectedKeys.every(key => this.approvalFor(key) !== null)
    }
    return true
  }

  get reviewedPrinters (): PrinterTile[] {
    return this.allPickCandidates.filter(tile => this.selectedKeys.includes(tile.key))
  }

  confirmed (key: string, check: PrePrintCheck): boolean {
    return this.confirmations[key]?.[check.id] === check.evidence
  }

  confirmCheck (key: string, check: PrePrintCheck, event: Event) {
    const checked = (event.target as HTMLInputElement).checked
    this.confirmations = {
      ...this.confirmations,
      [key]: { ...this.confirmations[key], [check.id]: checked ? check.evidence : undefined }
    }
  }

  approvalFor (key: string, plateClear = this.plateClear): PrePrintApproval | null {
    const review = this.reviews[key]
    const plate = review?.checks.find(check => check.id === 'plate')
    if (!this.current || !review || !plateClear || !plate) return null
    const confirmations = { ...this.confirmations[key], plate: plate.evidence }
    if (firstUnchecked(review.checks, confirmations)) return null
    return { target: key, checksum: this.current.checksum, route: review.route, confirmations, spoolId: review.spoolId }
  }

  @Watch('selectedKeys')
  onSelectedPrinters () {
    if (this.stage === 'pick') this.checkSelectedPrinters().catch(() => {})
  }

  async checkSelectedPrinters () {
    this.reviewAbort?.abort()
    this.reviews = {}
    this.reviewErrors = {}
    this.confirmations = {}
    this.checkingPrinters = false
    if (!this.request || !this.sendDeps || this.intent !== 'print' || !this.reviewedPrinters.length) return
    const controller = new AbortController()
    const deps = this.sendDeps
    const job = this.currentJob()
    this.reviewAbort = controller
    this.checkingPrinters = true
    for (const tile of this.reviewedPrinters) {
      if (controller.signal.aborted) return
      try {
        const review = await reviewPrePrint(tile.entry, job, deps, controller.signal)
        if (!controller.signal.aborted) this.reviews = { ...this.reviews, [tile.key]: review }
      } catch {
        if (!controller.signal.aborted) {
          this.reviewErrors = { ...this.reviewErrors, [tile.key]: 'Could not read this printer. Reconnect and refresh checks.' }
        }
      }
    }
    if (!controller.signal.aborted) {
      this.reviewAbort = null
      this.checkingPrinters = false
    }
  }

  get primaryButtonLabel (): string {
    const n = this.selectedKeys.length
    switch (this.intent) {
      case 'queue': return this.$tc('app.slicer.many.btn_queue', n, { n })
      case 'upload': return this.$tc('app.slicer.many.btn_upload', n, { n })
      default: return this.$tc('app.slicer.many.btn_print', n, { n })
    }
  }

  get inFlight (): boolean {
    return this.stage === 'sending' || this.rows.some(r => r.retrying || r.phase !== 'done')
  }

  /** Keep the picker open when connecting over Bluetooth / asking for access, unless opening an unconfirmed printer. */
  afterOpen () {
    if (this.navigateAfterOpen) {
      this.navigateAfterOpen = false
      this.emitDone()
      this.$router.push(printerHomePath()).catch(() => {})
    }
  }

  pickabilityFor (tile: PrinterTile): Pickability {
    const summary = this.current?.summary ?? { printerModel: null, nozzleMm: null, material: null, seconds: null }
    return tilePickability(tile, this.intent, summary)
  }

  loadedFactsFor (tile: PrinterTile): TileLoadedFacts {
    if (tile.entry.active !== null) {
      const facts = activePrinterFacts(this.$store, null)
      return { nozzleMm: facts.nozzleMm, material: facts.material }
    }
    const cloudMat = tile.entry.cloud ? cloudState.status[tile.entry.cloud.id]?.material?.name ?? null : null
    const lanMat = tile.entry.lan?.health?.status?.material?.name ?? null
    const material = tile.job?.material?.name ?? cloudMat ?? lanMat ?? null
    return { nozzleMm: null, material }
  }

  warningFor (tile: PrinterTile): string | null {
    if (!this.current) return null
    return tileWarning(this.current.summary, this.loadedFactsFor(tile))
  }

  setIntent (next: ManyIntent) {
    if (next === 'queue' && this.current?.library) return
    if (this.intent === next) return
    this.intent = next
    this.plateClear = false
    this.pruneSelection()
    this.checkSelectedPrinters().catch(() => {})
  }

  onIntentKeydown (event: KeyboardEvent, index: number) {
    const len = this.intentOptions.length
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % len
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + len) % len
    }
    if (nextIndex === null) return
    event.preventDefault()
    const next = this.intentOptions[nextIndex]
    if (!next) return
    this.setIntent(next.id)
    this.$nextTick(() => {
      const buttons = this.$refs.intentButtons as HTMLButtonElement[] | undefined
      buttons?.[nextIndex!]?.focus()
    })
  }

  toggleKey (key: string) {
    if (this.stage !== 'pick') return
    const tile = this.allPickCandidates.find(t => t.key === key)
    if (!tile || !this.pickabilityFor(tile).ok) return
    if (this.selectedKeys.includes(key)) {
      this.selectedKeys = this.selectedKeys.filter(k => k !== key)
    } else if (this.selectedKeys.length < LIMITS.manyPrinters) {
      this.selectedKeys = [...this.selectedKeys, key]
      this.plateClear = false
    }
  }

  toggleSelectAllReady () {
    if (this.allReadySelected) {
      const readySet = new Set(this.readyPickableTiles.map(t => t.key))
      this.selectedKeys = this.selectedKeys.filter(k => !readySet.has(k))
      return
    }
    const prevCount = this.selectedKeys.length
    const next = new Set(this.selectedKeys)
    for (const t of this.readyPickableTiles) {
      if (next.size >= LIMITS.manyPrinters) break
      next.add(t.key)
    }
    if (next.size > prevCount) {
      this.plateClear = false
    }
    this.selectedKeys = [...next]
  }

  pruneSelection () {
    if (!this.selectedKeys.length) return
    const allowed = new Set(this.allPickCandidates.filter(t => this.pickabilityFor(t).ok).map(t => t.key))
    const pruned = this.selectedKeys.filter(k => allowed.has(k))
    if (pruned.length !== this.selectedKeys.length) this.selectedKeys = pruned
  }

  @Watch('page')
  onPageChange () {
    if (this.stage === 'pick') this.pruneSelection()
  }

  @Watch('request', { immediate: true })
  onRequest (request: ManyPrintParams | null) {
    this.sessionId++
    this.navigateAfterOpen = false
    if (request) {
      this.abortActiveSends()
      this.shown = request
      this.stage = 'pick'
      this.intent = request.intent === 'queue' && request.library ? 'print' : request.intent
      this.selectedKeys = []
      this.plateClear = false
      this.reviews = {}
      this.approvals = {}
      this.retryPlate = {}
      this.rows = []
      this.hiddenWhileFinishing = false
      this.answered = false
      this.sendPromise = null
      this.startPolling()
      this.$nextTick(() => (this.$refs.dialog as M3Dialog | undefined)?.focus())
    } else {
      this.stopPolling()
      this.abortActiveSends()
    }
  }

  abortActiveSends () {
    this.reviewAbort?.abort()
    this.reviewAbort = null
    this.sendAbort?.abort()
    this.sendAbort = null
    for (const c of this.retryControllers) c.abort()
    this.retryControllers = []
  }

  beforeDestroy () {
    this.sessionId++
    this.navigateAfterOpen = false
    this.stopPolling()
    this.abortActiveSends()
  }

  startPolling () {
    this.stopPolling()
    loadForeign().catch(() => {})
    refreshCloudNearby().catch(() => {})
    refreshKnownPrinters().catch(() => {})
    refreshLanStatus().catch(() => {})
    startNearby().catch(() => {})
    this.statusTimer = visibleInterval(() => {
      refreshLanStatus().catch(() => {})
    }, STATUS_EVERY_MS)
    this.stopPresence = watchPresence()
  }

  stopPolling () {
    this.statusTimer?.()
    this.statusTimer = null
    this.stopPresence?.()
    this.stopPresence = null
    stopNearby()
  }

  currentJob (): SendJob {
    const req = this.current!
    return {
      name: req.name,
      bytes: req.body,
      checksum: req.checksum,
      intent: this.intent
    }
  }

  updateRowFromStep (key: string, step: SendStep, session = this.sessionId) {
    if (session !== this.sessionId) return
    const row = this.rows.find(r => r.key === key)
    if (!row) return
    if (step.phase === 'done') {
      row.phase = 'done'
      row.result = step.result
      row.retrying = false
    } else if (step.phase === 'uploading') {
      row.phase = 'uploading'
      row.sent = step.sent
      row.total = step.total
    } else {
      row.phase = step.phase
    }
    this.$emit('progress', toManyProgress(row.key, row.name, step))
  }

  freshEntryFor (row: SendRow): DirectoryEntry {
    return this.allPickCandidates.find(t => t.key === row.key)?.entry ?? { ...row.entry, active: null }
  }

  isBluetoothRetry (entry: DirectoryEntry, prevRoute?: PrintRouteKind): boolean {
    const chosen = this.sendDeps?.routeDeps?.chosenRoute?.(entry) ?? null
    if (chosen === 'bluetooth') return true
    if (chosen !== null) return false
    if (prevRoute === 'bluetooth' || entry.route === 'bluetooth') return true
    const id = entry.endpointId ?? entry.cloud?.id ?? entry.nearby?.endpointId ?? null
    if (id && this.sendDeps?.routeDeps?.wantsBluetooth?.(id) === true) return true
    return !!entry.nearby
  }

  waitForBleTurn (previous: Promise<void>, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', done)
        resolve()
      }
      signal.addEventListener('abort', done, { once: true })
      previous.then(done, done)
    })
  }

  async startSend () {
    if (!this.canSend || !this.request || !this.sendDeps) return
    const picked: PrinterTile[] = []
    for (const key of this.selectedKeys) {
      if (picked.length >= LIMITS.manyPrinters) break
      const tile = this.allPickCandidates.find(t => t.key === key)
      if (tile && this.pickabilityFor(tile).ok) picked.push(tile)
    }
    if (!picked.length) return

    this.approvals = {}
    const targets: SendTarget[] = picked.map(tile => {
      const prePrint = this.intent === 'print' ? this.approvalFor(tile.key) ?? undefined : undefined
      if (prePrint) this.approvals[tile.key] = prePrint
      return { key: tile.key, name: tile.name, entry: tile.entry, prePrint }
    })
    if (this.intent === 'print' && targets.some(target => !target.prePrint)) return

    const session = this.sessionId
    this.stage = 'sending'
    this.rows = picked.map(tile => ({
      key: tile.key,
      name: tile.name,
      entry: tile.entry,
      phase: 'waiting',
      sent: null,
      total: null,
      result: null,
      retrying: false
    }))
    for (const row of this.rows) {
      this.$emit('progress', { key: row.key, name: row.name, phase: 'waiting', sent: null, total: null })
    }

    const job = this.currentJob()
    const abort = new AbortController()
    this.sendAbort = abort

    const work = (async () => {
      const results = await sendMany(
        job,
        targets,
        this.sendDeps!,
        (key, step) => this.updateRowFromStep(key, step, session),
        abort.signal
      )
      if (session !== this.sessionId) return
      for (const res of results) {
        const row = this.rows.find(r => r.key === res.key)
        if (row && !row.result && !row.retrying) {
          row.phase = 'done'
          row.result = res
        }
      }
      this.stage = 'results'
      if (this.hiddenWhileFinishing && !this.inFlight) {
        this.emitDone()
      }
    })()

    this.sendPromise = work
    await work
  }

  get rowsToRecheck (): SendRow[] {
    return this.rows.filter(row => row.key in this.retryPlate && this.canRetry(row))
  }

  without<T> (all: Record<string, T>, key: string): Record<string, T> {
    return Object.fromEntries(Object.entries(all).filter(([k]) => k !== key))
  }

  setRetryPlate (key: string, clear: boolean) {
    this.retryPlate = { ...this.retryPlate, [key]: clear }
  }

  retryApproval (key: string): PrePrintApproval | null {
    return this.approvalFor(key, this.retryPlate[key] === true)
  }

  /**
   * Retry. A print is never sent again on the old answers: another job may have run since and left its part on the
   * plate. So the printer is read again and the plate confirmed again first. Queue and upload start nothing.
   */
  async askRetry (row: SendRow) {
    if (this.stage !== 'results' || !this.current || !this.sendDeps || row.retrying || !this.canRetry(row)) return
    if (this.intent !== 'print') return this.retryRow(row)
    const { key } = row
    const session = this.sessionId
    this.reviews = this.without(this.reviews, key)
    this.reviewErrors = this.without(this.reviewErrors, key)
    this.confirmations = this.without(this.confirmations, key)
    this.approvals = this.without(this.approvals, key)
    this.setRetryPlate(key, false)
    const controller = new AbortController()
    this.retryControllers.push(controller)
    try {
      const review = await reviewPrePrint(this.freshEntryFor(row), this.currentJob(), this.sendDeps, controller.signal)
      if (session === this.sessionId && !controller.signal.aborted) {
        this.setRetryPlate(key, false)
        this.reviews = { ...this.reviews, [key]: review }
      }
    } catch {
      if (session === this.sessionId && !controller.signal.aborted) {
        this.reviewErrors = { ...this.reviewErrors, [key]: 'Could not read this printer. Reconnect and check again.' }
      }
    } finally {
      this.retryControllers = this.retryControllers.filter(c => c !== controller)
    }
  }

  async retryRow (row: SendRow) {
    if (this.stage !== 'results' || !this.current || !this.sendDeps || row.retrying || !this.canRetry(row)) return
    const approval = this.intent === 'print' ? this.retryApproval(row.key) : null
    if (this.intent === 'print' && !approval) return
    if (approval) this.approvals = { ...this.approvals, [row.key]: approval }
    this.retryPlate = this.without(this.retryPlate, row.key)
    const session = this.sessionId
    const prevRoute = row.result?.route
    const freshEntry = this.freshEntryFor(row)
    row.entry = freshEntry
    row.retrying = true
    row.phase = 'waiting'
    row.sent = null
    row.total = null
    row.result = null
    this.$emit('progress', { key: row.key, name: row.name, phase: 'waiting', sent: null, total: null })

    const controller = new AbortController()
    this.retryControllers.push(controller)
    const needsBleSerial = this.isBluetoothRetry(freshEntry, prevRoute)
    const prevBleTail = this.bleRetryTail
    let releaseBle: () => void = () => {}
    if (needsBleSerial) {
      const currentBle = new Promise<void>((resolve) => { releaseBle = resolve })
      this.bleRetryTail = prevBleTail.then(() => currentBle, () => currentBle)
    }

    const target: SendTarget = { key: row.key, name: row.name, entry: freshEntry, prePrint: this.approvals[row.key] }
    try {
      if (needsBleSerial) {
        await this.waitForBleTurn(prevBleTail, controller.signal)
        if (session !== this.sessionId) return
      }
      const result = await sendOne(
        this.currentJob(),
        target,
        this.sendDeps,
        (key, step) => this.updateRowFromStep(key, step, session),
        controller.signal
      )
      if (session !== this.sessionId) return
      row.phase = 'done'
      row.result = result
    } finally {
      releaseBle()
      this.retryControllers = this.retryControllers.filter(c => c !== controller)
      if (session === this.sessionId) {
        row.retrying = false
        if (this.hiddenWhileFinishing && !this.inFlight) {
          this.emitDone()
        }
      }
    }
  }

  buildManyResult (): ManyResult {
    return {
      results: this.rows.map((row) => {
        if (row.result) return toManyPrinterResult(row.result)
        return {
          key: row.key,
          name: row.name,
          outcome: 'failed',
          error: { kind: 'cancelled', message: 'Cancelled' }
        }
      })
    }
  }

  emitDone () {
    if (this.answered) return
    this.answered = true
    this.$emit('done', this.buildManyResult())
  }

  finishDone () {
    if (this.inFlight) return
    this.emitDone()
  }

  handleClose () {
    if (this.answered) return
    if (this.stage === 'pick') {
      this.answered = true
      this.$emit('cancel')
      return
    }
    if (this.inFlight) {
      // Closing while sending keeps already-uploaded/started prints running and aborts ones not yet uploading.
      this.hiddenWhileFinishing = true
      this.sendAbort?.abort()
      for (const c of this.retryControllers) c.abort()
      return
    }
    this.emitDone()
  }

  goToPrinters () {
    if (!this.answered) {
      this.answered = true
      this.$emit('cancel')
    }
    this.$router.push('/').catch(() => {})
  }

  openUnconfirmed (row: SendRow) {
    if (this.inFlight) return
    const session = this.sessionId
    const entry = this.freshEntryFor(row)
    if (entry.active !== null) {
      this.emitDone()
      this.$router.push(printerHomePath()).catch(() => {})
      return
    }
    this.navigateAfterOpen = true
    Promise.resolve(this.openEntry(entry)).finally(() => {
      if (session === this.sessionId) {
        this.navigateAfterOpen = false
      }
    })
  }

  isRowRunning (row: SendRow): boolean {
    return row.retrying || row.phase !== 'done'
  }

  isRowSuccess (row: SendRow): boolean {
    const o = row.result?.outcome
    return row.phase === 'done' && (o === 'started' || o === 'queued' || (o === 'uploaded' && !row.result?.reason))
  }

  watchHref (row: SendRow): string {
    if (row.result?.outcome !== 'started') return ''
    const library = this.current?.library
    const id = row.entry.cloud?.id ?? row.entry.endpointId
    if (id) return watchEntryPath(id, library) ?? ''
    const slug = row.entry.active !== null ? activeSlug() : null
    return (slug && watchControlPath(slug, library)) ?? ''
  }

  isUnconfirmed (row: SendRow): boolean {
    return row.phase === 'done' && row.result?.outcome === 'failed' && row.result.error?.kind === 'unconfirmed'
  }

  canRetry (row: SendRow): boolean {
    return row.phase === 'done' && !this.isUnconfirmed(row) && (row.result?.outcome === 'failed' || row.result?.outcome === 'skipped')
  }

  rowIconClass (row: SendRow): string {
    if (this.isRowRunning(row)) return 'row__icon--accent'
    if (this.isRowSuccess(row)) return 'pm__icon--ok'
    if (row.result?.outcome === 'failed') return 'pm__icon--err'
    if (row.result?.outcome === 'skipped' || row.result?.outcome === 'uploaded') return 'pm__icon--warn'
    return ''
  }

  rowToneClass (row: SendRow): string {
    if (this.isRowRunning(row)) return 'tone--run'
    if (this.isRowSuccess(row)) return 'tone--ok'
    if (row.result?.outcome === 'failed') return 'tone--err'
    if (row.result?.outcome === 'skipped' || row.result?.outcome === 'uploaded') return 'tone--warn'
    return ''
  }

  rowStatusText (row: SendRow): string {
    switch (row.phase) {
      case 'waiting':
      case 'checking':
        return this.$t('app.slicer.many.phase_waiting').toString()
      case 'uploading': {
        if (row.total && row.total > 0 && row.sent !== null) {
          const pct = Math.min(100, Math.round((row.sent / row.total) * 100))
          return this.$t('app.slicer.many.phase_uploading', { n: pct }).toString()
        }
        return this.$t('app.slicer.many.phase_uploading_indeterminate').toString()
      }
      case 'starting':
        return this.$t('app.slicer.many.phase_starting').toString()
      case 'queuing':
        return this.$t('app.slicer.many.phase_queueing').toString()
      case 'done': {
        const res = row.result
        if (!res) return ''
        switch (res.outcome) {
          case 'started': return this.$t('app.slicer.many.outcome_started').toString()
          case 'queued': return this.$t('app.slicer.many.outcome_queued').toString()
          case 'uploaded':
            return res.reason
              ? `${this.$t('app.slicer.many.outcome_uploaded')} · ${res.reason}`
              : this.$t('app.slicer.many.outcome_uploaded').toString()
          case 'skipped':
            return this.$t('app.slicer.many.outcome_skipped', { reason: res.reason || 'Printer is busy' }).toString()
          case 'failed':
            return this.$t('app.slicer.many.outcome_failed', { reason: res.error?.message || res.reason || 'Error' }).toString()
        }
      }
    }
  }
}
</script>

<style lang="scss" src="@/components/printers/printers-ui.scss"></style>

<style lang="scss" scoped>
  .print-many {
    display: flex;
    flex-direction: column;
    gap: 16px;
    color: var(--m3d-text);
  }

  .pm__summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
  }

  .pm__file-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .pm__file {
    font-family: var(--m3d-font-mono);
    font-size: 13px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .pm__facts {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .pm__toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .pm__count {
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .pm__grid-wrap {
    max-height: 52vh;
    padding-right: 2px;
    overflow-y: auto;
  }

  .pm__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 36px 16px;
    border-radius: 18px;
    background: var(--m3d-surface-2);
    text-align: center;

    b {
      font-size: 16px;
    }
  }

  .pm__empty-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: var(--m3d-surface);
    color: var(--m3d-text-muted);
  }

  .pm__empty-text {
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .pm__empty-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
    margin-top: 8px;
  }

  .pm__signin {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .pm__signin-text {
    flex: 1 1 200px;
  }

  .pm__results {
    border: 1px solid var(--m3d-border);
  }

  .pm__row-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
  }

  .pm__icon--ok {
    background: color-mix(in srgb, var(--m3d-success) 16%, transparent);
    color: var(--m3d-success);
  }

  .pm__icon--warn {
    background: color-mix(in srgb, var(--m3d-warning) 16%, transparent);
    color: var(--m3d-warning);
  }

  .pm__icon--err {
    background: color-mix(in srgb, var(--m3d-danger) 16%, transparent);
    color: var(--m3d-danger);
  }

  .print-many--phone .pm__grid-wrap {
    max-height: 46vh;
  }
  .pm__checks {
    display: grid;
    gap: var(--m3d-space-2);
    padding: var(--m3d-space-3);
    border-radius: var(--m3d-radius-sm);
    background: var(--m3d-fill-2);

    li {
      margin-block: var(--m3d-space-2);
    }

    li > span {
      display: block;
      color: var(--m3d-text-muted);
    }
  }
</style>
