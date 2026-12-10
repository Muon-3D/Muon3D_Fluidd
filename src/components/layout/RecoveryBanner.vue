<template>
  <div
    v-if="visible"
    class="recovery-bar"
    :class="`recovery-bar--${phase}`"
    :role="isDanger ? 'alert' : 'status'"
    :aria-live="isDanger ? 'assertive' : 'polite'"
    data-tid="recovery-banner"
    :data-phase="phase"
  >
    <div class="recovery-bar__row">
      <div class="recovery-bar__lead">
        <span class="recovery-bar__ico">
          <span
            v-if="isSpinning"
            class="recovery-bar__spin"
            aria-hidden="true"
          />
          <frame-icon
            v-else
            :name="phase === 'back' ? 'check' : 'alert'"
            small
          />
        </span>
        <div class="recovery-bar__words">
          <span
            class="recovery-bar__text"
            data-tid="recovery-text"
          >{{ text }}</span>
          <span
            v-if="showViewerNote"
            class="recovery-bar__detail"
            data-tid="recovery-viewer-note"
          >{{ viewerNote }}</span>
        </div>
      </div>
      <button
        v-if="showRestartButton"
        type="button"
        class="cbtn cbtn--primary recovery-bar__btn"
        :disabled="busy"
        :aria-busy="busy ? 'true' : 'false'"
        data-tid="recovery-restart"
        @click="onRestart"
      >
        {{ buttonLabel }}
      </button>
      <!-- KAN-7224: only with VITE_CONTROL_REPORTS on. One report per incident from here. -->
      <span
        v-if="showReport && sentNumber"
        class="recovery-bar__sent"
        data-tid="recovery-report-sent"
      >Report sent · <span class="recovery-bar__sent-number">{{ sentNumber }}</span></span>
      <button
        v-else-if="showReport"
        type="button"
        class="cbtn recovery-bar__btn"
        data-tid="recovery-report"
        @click="onReport"
      >
        Send a report
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import { recoveryController, recoveryState } from '@/services/recovery/controller'
import { bannerText, canRunAction, VIEWER_NOTE, type RecoveryPhase } from '@/services/recovery/model'
import { cloudFeatureEnabled } from '@/services/flags'
import { EventBus } from '@/eventBus'

/**
 * Top banner across every printer page of Control showing automatic recovery
 * progress for Klipper, MCUs and Moonraker, and surfacing the manual restart
 * button when automatic recovery gives up, is held (e-stop / thermal safety),
 * or is turned off (KAN-9069).
 */
@Component({})
export default class RecoveryBanner extends Vue {
  busy = false
  readonly viewerNote = VIEWER_NOTE
  /** Send a report (KAN-7224, VITE_CONTROL_REPORTS). Off, nothing of it is drawn or listened for. */
  readonly reportsOn = cloudFeatureEnabled('VITE_CONTROL_REPORTS')
  /** The number of the report filed from this incident. */
  sentNumber = ''

  created () {
    if (this.reportsOn) EventBus.bus.$on('report-sent', this.onReportSent)
  }

  beforeDestroy () {
    if (this.reportsOn) EventBus.bus.$off('report-sent', this.onReportSent)
  }

  get incidentKey (): string {
    const incident = recoveryState.incident
    return incident ? `${incident.kind}|${incident.fingerprint}` : ''
  }

  @Watch('incidentKey')
  onIncidentChange () {
    this.sentNumber = ''
  }

  get showReport (): boolean {
    return this.reportsOn && this.isDanger && !!recoveryState.incident
  }

  /** Opens the report sheet with this incident's signature and error: `Recovery: <kind> @ <short message>`. */
  async onReport () {
    const incident = recoveryState.incident
    if (!incident) return
    const { recoveryReport } = await import('@/services/reports/signature')
    EventBus.bus.$emit('send-report', { source: 'error-card', area: 'Recovery', ...recoveryReport(incident.kind, incident.message) })
  }

  onReportSent (done: { number: string, area?: string }) {
    if (done.area === 'Recovery') this.sentNumber = done.number
  }

  get phase (): RecoveryPhase {
    return recoveryState.phase
  }

  get visible (): boolean {
    // A Moonraker drop is shown by ConnectionBanner alone; the bell still carries the Reconnect button.
    if (recoveryState.incident?.kind === 'moonraker_unreachable') return false
    return this.phase !== 'idle'
  }

  get isSpinning (): boolean {
    return this.phase === 'waiting' || this.phase === 'restarting'
  }

  get isDanger (): boolean {
    return this.phase === 'failed' || this.phase === 'held'
  }

  get text (): string {
    return bannerText(recoveryState)
  }

  get canAct (): boolean {
    return canRunAction(recoveryState.incident, recoveryState.canControl)
  }

  get showRestartButton (): boolean {
    return this.isDanger && this.canAct && !!recoveryState.incident
  }

  get showViewerNote (): boolean {
    return this.isDanger && !this.canAct && !!recoveryState.incident && recoveryState.incident.action !== 'reconnect'
  }

  get buttonLabel (): string {
    return recoveryState.incident?.buttonLabel ?? 'Restart Klipper'
  }

  async onRestart () {
    if (this.busy) return
    this.busy = true
    try {
      await recoveryController.requestManualRestart(this.$confirm)
    } finally {
      this.busy = false
    }
  }
}
</script>

<style lang="scss" scoped>
  .recovery-bar {
    width: 100%;
    box-sizing: border-box;
    margin: 0 0 16px;
    padding: 12px 16px;
    border: 1px solid var(--m3d-border);
    border-radius: 10px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 14px;
  }

  .recovery-bar--failed,
  .recovery-bar--held {
    border-color: var(--m3d-danger);

    .recovery-bar__ico {
      color: var(--m3d-danger);
    }
  }

  .recovery-bar--back {
    border-color: var(--m3d-ok, #46c37b);

    .recovery-bar__ico {
      color: var(--m3d-ok, #46c37b);
    }
  }

  .recovery-bar__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px 16px;
    min-width: 0;
  }

  .recovery-bar__lead {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    flex: 1 1 220px;
    min-width: 0;
  }

  .recovery-bar__ico {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    margin-top: 1px;
    color: var(--m3d-text-muted);
  }

  .recovery-bar__spin {
    width: 16px;
    height: 16px;
    border: 2px solid var(--m3d-border);
    border-top-color: var(--m3d-accent, #3cc5b5);
    border-radius: 50%;
    animation: recovery-spin 0.9s linear infinite;
  }

  .recovery-bar__sent {
    flex: 0 1 auto;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .recovery-bar__sent-number {
    font-family: var(--m3d-font-mono);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  @keyframes recovery-spin {
    to { transform: rotate(360deg); }
  }

  .recovery-bar__words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .recovery-bar__text {
    font-weight: 600;
  }

  .recovery-bar__detail {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .recovery-bar__btn {
    flex: 0 1 auto;
    max-width: 100%;
    white-space: normal;
    text-align: center;
  }

  @media (max-width: 599px) {
    .recovery-bar__btn {
      flex-basis: 100%;
      width: 100%;
      min-height: 44px;
    }
  }
</style>
