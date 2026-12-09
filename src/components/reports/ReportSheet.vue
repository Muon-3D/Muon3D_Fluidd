<template>
  <v-dialog
    :value="value"
    :persistent="sending"
    content-class="m3d-sheet"
    transition="m3d-sheet-slide"
    @input="onInput"
  >
    <div
      class="report-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-title"
      data-tid="report-sheet"
      @keydown.enter.ctrl.exact="onSend"
      @keydown.enter.meta.exact="onSend"
    >
      <span
        class="report-sheet__handle"
        aria-hidden="true"
      />
      <button
        type="button"
        class="report-sheet__close"
        aria-label="Close"
        :disabled="sending"
        data-tid="report-close"
        @click="onCancel"
      >
        <frame-icon name="x" />
      </button>

      <transition
        name="m3d-sheet-content"
        mode="out-in"
      >
        <div
          v-if="!sent"
          key="form"
          class="report-sheet__page"
        >
          <span class="report-sheet__eyebrow">Report</span>
          <h2
            id="report-title"
            class="report-sheet__title"
          >
            Send a report
          </h2>
          <p
            class="report-sheet__lead"
            data-tid="report-lead"
          >
            {{ lead }}
          </p>

          <span
            id="report-list-label"
            class="report-sheet__label"
          >What we’ll send</span>
          <report-checklist
            :rows="rows"
            :lines="lines"
            :expanded.sync="expanded"
          />

          <div
            v-if="printer"
            class="report-sheet__logs"
            data-tid="report-logs-row"
          >
            <div class="report-sheet__logs-text">
              <span
                id="report-logs-label"
                class="report-sheet__logs-name"
              >Include printer logs</span>
              <span
                id="report-logs-sub"
                class="report-sheet__logs-sub"
                data-tid="report-logs-size"
              >{{ printer.name }} · {{ sizeText }}</span>
              <span
                id="report-logs-note"
                class="report-sheet__logs-sub"
                data-tid="report-logs-note"
              >The Klipper and Moonraker logs list G-code file names.</span>
            </div>
            <toggle-switch
              ref="logsSwitch"
              v-model="includeLogs"
              aria-labelledby="report-logs-label"
              aria-describedby="report-logs-sub report-logs-note"
              :disabled="sending"
              data-tid="report-include-logs"
            />
          </div>

          <label
            class="report-sheet__label"
            for="report-note"
          >Add a note (optional)</label>
          <textarea
            id="report-note"
            ref="note"
            v-model="note"
            class="report-sheet__note"
            placeholder="What were you doing when it happened?"
            maxlength="2000"
            :disabled="sending"
            data-tid="report-note"
          />
          <span
            v-if="left < 200"
            class="report-sheet__counter"
            data-tid="report-note-left"
          >{{ left.toLocaleString('en-US') }} left</span>

          <p class="report-sheet__fine">
            Nothing else is sent.
            <template v-if="accountText">
              <br>{{ accountText }}
            </template>
          </p>

          <p
            v-if="offline"
            class="report-sheet__warn"
            role="alert"
            data-tid="report-offline"
          >
            You’re offline. Connect to send the report.
          </p>
          <div
            v-if="failure"
            class="report-sheet__error"
            role="alert"
            data-tid="report-error"
          >
            <span>{{ failure.text }}</span>
            <code
              v-if="failure.problem"
              class="report-sheet__problem"
              data-tid="report-problem"
            >{{ failure.problem }}</code>
          </div>

          <div class="report-sheet__actions">
            <button
              type="button"
              class="cbtn report-sheet__btn"
              :disabled="sending"
              data-tid="report-cancel"
              @click="onCancel"
            >
              Cancel
            </button>
            <button
              type="button"
              class="cbtn cbtn--primary report-sheet__btn"
              :disabled="sending || offline"
              :aria-busy="sending ? 'true' : 'false'"
              data-tid="report-send"
              @click="onSend"
            >
              <span
                v-if="sending"
                class="report-sheet__spin"
                aria-hidden="true"
              />
              {{ sending ? 'Sending…' : 'Send' }}
            </button>
          </div>
        </div>

        <div
          v-else
          key="sent"
          class="report-sheet__page"
        >
          <span class="report-sheet__eyebrow">Report</span>
          <span class="report-sheet__disc">
            <frame-icon name="check" />
          </span>
          <h2
            id="report-title"
            class="report-sheet__title"
            role="status"
            data-tid="report-sent-title"
          >
            Report <span class="report-sheet__mono">{{ number }}</span> sent
          </h2>
          <div class="report-sheet__number">
            <span
              ref="numberText"
              class="report-sheet__number-text"
              data-tid="report-number"
            >{{ number }}</span>
            <button
              type="button"
              class="cbtn cbtn--sm report-sheet__copy"
              data-tid="report-copy"
              @click="onCopy"
            >
              <frame-icon name="copy" />
              {{ copyLabel }}
            </button>
          </div>
          <p class="report-sheet__lead">
            Quote this number if you contact support.
          </p>
          <p
            v-if="logsFailed"
            class="report-sheet__fine"
            data-tid="report-logs-failed"
          >
            Printer logs couldn’t be attached.
          </p>
          <div class="report-sheet__actions">
            <button
              type="button"
              class="cbtn cbtn--primary report-sheet__btn"
              data-tid="report-done"
              @click="$emit('close')"
            >
              Done
            </button>
          </div>
        </div>
      </transition>
    </div>
  </v-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import ReportChecklist, { type ChecklistRow } from './ReportChecklist.vue'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import { NO_ERROR, ReportError, sendReport, signedIn, MAX_NOTE_CHARS } from '@/services/reports/api'
import { tail } from '@/services/reports/console-ring'
import { clientEnv, controlChannel, controlVersion, platformString, printerFirmware } from '@/services/reports/env'
import { formatBytes, logsSize, type PrinterRef } from '@/services/reports/logs'
import { lastPrefault, PREFAULT_WINDOW_MS } from '@/services/reports/prefault'
import { signatureOf } from '@/services/reports/signature'
import { accountLine, errorRowLabel, humanPart, isRecovery, leadText, type SendReportPayload } from '@/services/reports/types'
import { currentAccount } from '@/services/muon-cloud/account-events'

interface Failure {
  text: string;
  problem?: string;
}

/**
 * The Send a report sheet (11.2) and its Sent state (11.3): a right sheet on a desktop, a bottom sheet on a phone. It
 * lists exactly what a report holds, lets the person switch the printer logs off and add a note, and says the report
 * number once it is filed. Opened by `ReportSheetHost` for the `send-report` event.
 */
@Component({ components: { ReportChecklist, ToggleSwitch } })
export default class ReportSheet extends Vue {
  @Prop({ type: Boolean })
  readonly value!: boolean

  @Prop({ type: Object, required: true })
  readonly payload!: SendReportPayload & { printer: PrinterRef | null }

  note = ''
  includeLogs = true
  expanded = false
  sending = false
  sent = false
  number = ''
  logsFailed = false
  failure: Failure | null = null
  offline = typeof navigator !== 'undefined' && navigator.onLine === false
  size: number | null = null
  sizeKnown = false
  copyLabel = 'Copy'
  /** The console lines as they were when the sheet opened: what View shows is what is sent. */
  lines: string[] = tail()
  signed = signedIn()
  /** The account the sheet showed ("Sending as"): a report is attached to that one only. */
  accountId: string | null = this.signed ? currentAccount().id : null
  account = this.signed ? (currentAccount().name ?? '') : ''
  private abort: AbortController | null = null
  private copyTimer: ReturnType<typeof setTimeout> | null = null

  get printer (): PrinterRef | null {
    return this.payload.printer
  }

  get area (): string {
    return this.payload.area ?? 'Menu'
  }

  get made (): { signature: string, error: string } | null {
    if (this.payload.signature && this.payload.error) return { signature: this.payload.signature, error: this.payload.error }
    if (this.payload.err != null) return signatureOf(this.area, this.payload.err)
    return null
  }

  get sentError (): { signature: string, error: string } {
    return this.made ?? signatureOf(this.area, NO_ERROR)
  }

  get accountText (): string | null {
    return accountLine(this.signed, this.account)
  }

  get lead (): string {
    return leadText(this.payload)
  }

  get left (): number {
    return MAX_NOTE_CHARS - this.note.length
  }

  get sizeText (): string {
    return this.sizeKnown && this.size !== null ? `about ${formatBytes(this.size)}` : 'size unknown'
  }

  get snapshot () {
    return this.printer ? lastPrefault(this.printer.apiUrl) : null
  }

  get rows (): ChecklistRow[] {
    const rows: ChecklistRow[] = [
      { tid: 'report-row-version', label: 'App version', value: `Control ${controlVersion()}` },
      { tid: 'report-row-browser', label: 'Browser', value: platformString(clientEnv()) },
      { tid: 'report-row-channel', label: 'Channel', value: controlChannel() },
      {
        tid: 'report-row-error',
        label: errorRowLabel(this.payload),
        // What is sent: the error's own text, or for a menu report the fixed line that stands in for one.
        value: humanPart(this.sentError.signature),
        // The exact text that is sent, redacted: View shows it.
        detail: this.sentError.error
      },
      { tid: 'report-row-lines', label: 'The last 50 console lines', lines: true }
    ]
    // Everything the request carries is listed here: the stack trace of the error, the graphics card, the printer's
    // firmware, the page the person is on, and (signed in) the printer id linked to the account.
    // A recovery incident carries Klipper's message, not a stack trace.
    if (this.made && !isRecovery(this.payload)) rows.splice(4, 0, { tid: 'report-row-trace', label: 'Error stack trace', value: 'Redacted, up to 8 frames' })
    const gpu = clientEnv().gpu
    if (gpu) rows.push({ tid: 'report-row-gpu', label: 'Graphics', value: gpu })
    const firmware = printerFirmware()
    if (firmware) rows.push({ tid: 'report-row-firmware', label: 'Printer firmware', value: firmware })
    const route = this.routeTemplate()
    if (route) rows.push({ tid: 'report-row-route', label: 'Current page', value: route })
    if (this.signed && this.printer?.id) {
      rows.push({ tid: 'report-row-printer', label: 'Printer and account', value: `This printer’s id (${this.printer.id}), linked to ${this.account || 'your account'}` })
    }
    // The pre-fault buffer travels in the logs bundle, so it is named only while the logs are on.
    if (this.snapshot && this.includeLogs) {
      rows.push({ tid: 'report-row-prefault', label: 'Printer events', value: `Last ${Math.round(PREFAULT_WINDOW_MS / 1000)} s before the fault` })
    }
    return rows
  }

  created () {
    window.addEventListener('online', this.onNet)
    window.addEventListener('offline', this.onNet)
    if (this.printer) {
      logsSize(this.printer).then(size => {
        this.size = size
        this.sizeKnown = true
      }).catch(() => { this.sizeKnown = true })
    }
  }

  mounted () {
    this.focusFirst()
  }

  beforeDestroy () {
    window.removeEventListener('online', this.onNet)
    window.removeEventListener('offline', this.onNet)
    this.abort?.abort()
    if (this.copyTimer) clearTimeout(this.copyTimer)
  }

  @Watch('value')
  onValue (open: boolean) {
    if (open) this.focusFirst()
  }

  /** First focus: the logs switch when there is one, else the note. Vuetify draws a dialog's content a moment late. */
  focusFirst (tries = 12) {
    this.$nextTick(() => {
      const target = (this.printer ? (this.$refs.logsSwitch as Vue | undefined)?.$el : this.$refs.note) as HTMLElement | undefined
      target?.focus?.()
      if (this.value && !this.sent && tries > 0 && (!target || document.activeElement !== target)) {
        setTimeout(() => this.focusFirst(tries - 1), 40)
      }
    })
  }

  onNet () {
    this.offline = navigator.onLine === false
  }

  onInput (open: boolean) {
    if (!open && !this.sending) this.$emit('close')
  }

  onCancel () {
    if (!this.sending) this.$emit('close')
  }

  async onSend () {
    if (this.sending || this.sent || this.offline) return
    this.sending = true
    this.failure = null
    this.abort = new AbortController()
    try {
      const sent = await sendReport({
        area: this.area,
        err: this.payload.err,
        signature: this.payload.signature,
        error: this.payload.error,
        note: this.note,
        printer: this.printer,
        includeLogs: this.includeLogs && !!this.printer,
        consoleTail: this.lines,
        route: this.routeTemplate(),
        signedIn: this.signed,
        accountId: this.accountId
      }, this.abort.signal)
      this.number = sent.number
      this.logsFailed = sent.logsFailed
      this.sent = true
      this.$emit('sent', { number: sent.number })
      this.$nextTick(() => (this.$el.querySelector('[data-tid="report-done"]') as HTMLElement | null)?.focus())
    } catch (error) {
      if (!(error instanceof ReportError)) {
        // Aborted: the sheet is closing.
        if ((error as { name?: string }).name !== 'AbortError') this.failure = this.failureOf(null)
      } else {
        console.warn('[reports] E_REPORT_SEND')
        this.failure = this.failureOf(error)
      }
    } finally {
      this.sending = false
    }
  }

  routeTemplate (): string | undefined {
    const matched = this.$route?.matched
    return matched?.length ? matched[matched.length - 1].path || undefined : undefined
  }

  failureOf (error: ReportError | null): Failure {
    if (error?.status === 429) {
      const minutes = Math.max(1, Math.ceil((error.retryAfterS ?? 60) / 60))
      return { text: `Too many reports from this network. Try again in ${minutes} min.` }
    }
    const parts = [error?.code ?? (error?.status ? String(error.status) : 'network'), error?.requestId].filter(Boolean)
    return { text: 'Couldn’t send the report. Try again.', problem: parts.join(' · ') }
  }

  async onCopy () {
    let done = false
    try {
      await navigator.clipboard.writeText(this.number)
      done = true
    } catch { /* selected below */ }
    if (done) {
      this.copyLabel = 'Copied'
    } else {
      const el = this.$refs.numberText as HTMLElement | undefined
      const range = document.createRange()
      if (el) {
        range.selectNodeContents(el)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
      this.copyLabel = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Press ⌘ C' : 'Press Ctrl C'
    }
    if (this.copyTimer) clearTimeout(this.copyTimer)
    this.copyTimer = setTimeout(() => { this.copyLabel = 'Copy' }, 2000)
  }
}
</script>

<style lang="scss" scoped>
.report-sheet {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100%;
  box-sizing: border-box;
  padding: 28px;
  background: var(--m3d-surface);
  color: var(--m3d-text);

  &__page {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 14px;
  }

  &__handle {
    display: none;
  }

  &__close {
    position: absolute;
    top: 22px;
    right: 20px;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    cursor: pointer;

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }

    .frame-icon {
      width: 18px;
      height: 18px;
    }
  }

  &__eyebrow {
    color: color-mix(in srgb, var(--m3d-accent) 80%, var(--m3d-text));
    font-size: 12px;
    font-weight: 600;
  }

  &__title {
    margin: 0;
    font-size: 19px;
    font-weight: 600;
    line-height: 1.3;
    outline: none;
  }

  &__mono {
    font-family: var(--m3d-font-mono);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  &__lead {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
    line-height: 1.45;
  }

  &__label {
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-weight: 600;
  }

  &__logs {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 16px;
    background: var(--m3d-fill-2);

    &-text {
      display: flex;
      min-width: 0;
      flex-direction: column;
      gap: 2px;
    }

    &-name {
      font-size: 14px;
      font-weight: 600;
    }

    &-sub {
      color: var(--m3d-text-muted);
      font-size: 13px;
      font-variant-numeric: tabular-nums;
    }
  }

  &__note {
    box-sizing: border-box;
    width: 100%;
    min-height: 96px;
    padding: 10px 12px;
    border: 0;
    border-radius: 10px;
    background: var(--m3d-fill);
    color: var(--m3d-text);
    font: inherit;
    font-size: 15px;
    resize: vertical;

    &::placeholder {
      color: var(--m3d-text-muted);
    }

    &:focus-visible {
      outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent));
      outline-offset: 1px;
    }
  }

  &__counter {
    margin-top: -8px;
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  &__fine {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 12px;
    line-height: 1.5;
  }

  &__warn,
  &__error {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    font-size: 13px;
  }

  &__warn {
    color: var(--m3d-warning);
  }

  &__error {
    color: var(--m3d-danger);
  }

  &__problem {
    color: var(--m3d-text-muted);
    font-family: var(--m3d-font-mono);
    font-size: 12px;
    user-select: all;
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: auto;
    padding-top: 8px;
  }

  &__btn {
    min-width: 96px;
  }

  &__spin {
    width: 16px;
    height: 16px;
    border: 2px solid currentcolor;
    border-top-color: transparent;
    border-radius: 50%;
    animation: report-spin 0.9s linear infinite;
  }

  &__disc {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--m3d-success) 12%, transparent);
    color: var(--m3d-success);

    .frame-icon {
      width: 22px;
      height: 22px;
    }
  }

  &__number {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 52px;
    padding: 0 8px 0 16px;
    border-radius: 16px;
    background: var(--m3d-fill);

    &-text {
      font-family: var(--m3d-font-mono);
      font-size: 20px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
  }

  &__copy {
    height: 32px;
    min-width: 0;
    padding: 0 12px;
    font-size: 13px;

    .frame-icon {
      width: 16px;
      height: 16px;
    }
  }
}

@keyframes report-spin {
  to { transform: rotate(360deg); }
}

@media (max-width: 599px) {
  .report-sheet {
    padding: 20px 18px 18px;

    &__handle {
      display: block;
      align-self: center;
      width: 36px;
      height: 5px;
      margin-bottom: 6px;
      border-radius: 999px;
      background: var(--m3d-fill-strong);
    }

    &__close {
      top: 16px;
      right: 14px;
    }

    &__actions {
      flex-direction: column-reverse;
    }

    &__btn {
      width: 100%;
    }
  }
}
</style>

<style lang="scss">
// The sheet itself is Vuetify's dialog content, outside this component's root: right sheet, or bottom sheet on a phone.
// No z-index here: Vuetify stacks dialogs above the app bar (SPEC 1.2).
.v-dialog.m3d-sheet {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 420px;
  max-width: 100%;
  max-height: none;
  margin: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 28px 0 0 28px;
  background: var(--m3d-surface);
  box-shadow: var(--m3d-shadow-float);
}

@media (max-width: 599px) {
  .v-dialog.m3d-sheet {
    top: auto;
    left: 0;
    width: 100%;
    max-height: 92vh;
    border-radius: 22px 22px 0 0;
  }
}

.m3d-sheet-slide-enter-active {
  transition: transform var(--m3d-motion-slow) var(--m3d-ease-enter), opacity var(--m3d-motion-slow) var(--m3d-ease-enter);
}

.m3d-sheet-slide-leave-active {
  transition: transform 255ms var(--m3d-ease-exit), opacity 255ms var(--m3d-ease-exit);
}

.m3d-sheet-slide-enter,
.m3d-sheet-slide-leave-to {
  opacity: 0;
  transform: translateX(24px);
}

@media (max-width: 599px) {
  .m3d-sheet-slide-enter,
  .m3d-sheet-slide-leave-to {
    transform: translateY(100%);
  }
}

.m3d-sheet-content-leave-active {
  transition: opacity 120ms var(--m3d-ease-exit);
}

.m3d-sheet-content-enter-active {
  transition: opacity var(--m3d-motion-base) var(--m3d-ease-enter), transform var(--m3d-motion-base) var(--m3d-ease-enter);
}

.m3d-sheet-content-leave-to {
  opacity: 0;
}

.m3d-sheet-content-enter {
  opacity: 0;
  transform: translateY(8px);
}

@media (prefers-reduced-motion: reduce) {
  .m3d-sheet-slide-enter,
  .m3d-sheet-slide-leave-to,
  .m3d-sheet-content-enter {
    transform: none;
  }
}

html.m3d-reduced-motion {
  .m3d-sheet-slide-enter,
  .m3d-sheet-slide-leave-to,
  .m3d-sheet-content-enter {
    transform: none;
  }
}
</style>
