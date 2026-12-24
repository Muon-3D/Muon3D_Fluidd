<template>
  <div
    class="ov-actions"
    data-tid="overview-actions"
  >
    <template v-if="jobOn">
      <button
        type="button"
        class="ov-actions__btn"
        :disabled="!controlReady"
        :title="lockReason || undefined"
        data-tid="overview-pause"
        @click="pauseOrResume"
      >
        <v-icon small>
          {{ printerPaused ? '$resume' : '$pause' }}
        </v-icon>
        {{ printerPaused ? 'Resume' : 'Pause' }}
      </button>
      <button
        type="button"
        class="ov-actions__btn ov-actions__btn--danger"
        :disabled="!controlReady"
        :title="lockReason || undefined"
        data-tid="overview-stop"
        @click="stopPrint"
      >
        <v-icon small>
          $stop
        </v-icon>
        Stop print
      </button>
    </template>
    <template v-else>
      <button
        type="button"
        class="ov-actions__btn"
        :disabled="!socketConnected"
        data-tid="overview-upload"
        @click="upload"
      >
        <frame-icon
          name="upload"
          small
        />
        Upload
      </button>
      <router-link
        class="ov-actions__btn ov-actions__btn--primary"
        :to="jobsPath"
        data-tid="overview-print-a-file"
      >
        <v-icon small>
          $play
        </v-icon>
        Print a file
      </router-link>
    </template>
  </div>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import ControlMixin from '@/mixins/control'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import { activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import { cloudState } from '@/services/muon-cloud/state'
import { printerIdentity } from '@/services/printer-identity'
import { checkBound, type OnScreen } from '@/util/bound-confirm'
import { shownPrinterName } from '@/util/printer-name'

/** Overview's page actions: Pause and Stop while it prints; Upload and Print a file when it doesn't. */
@Component({})
export default class OverviewActions extends Mixins(ControlMixin) {
  /** A print is running or paused. Not named `busy`: that is ControlMixin's, and wider (homing, a macro), and a move waiting to be sent is judged by it. */
  get jobOn (): boolean {
    return this.printerPrinting || this.printerPaused
  }

  /** Why Pause and Stop print are off, for the person looking: connected but only watching is not a connection problem. */
  get lockReason (): string {
    if (this.socketConnected && !this.commandControlAvailable) return 'You can watch this printer, not control it.'
    return this.controlLock
  }

  get jobsPath (): string {
    return scopedPath('/jobs', activeSlug())
  }

  /** Pause or Resume, for whoever may control this printer: not for a viewer, or with no role (same gate as the Overview job tile). */
  pauseOrResume () {
    if (!this.controlReady || !this.jobOn) return
    if (this.printerPaused) this.resumePrint()
    else this.pausePrint()
  }

  /** The printer and the job this page shows now. */
  onScreen (): OnScreen {
    const stats = this.$store.state.printer.printer.print_stats as { filename?: string, print_duration?: number } | undefined
    const running = (this.$store.state.history?.jobs as Array<{ job_id: string, status: string }> | undefined)?.find(job => job.status === 'in_progress')
    return {
      printerKey: printerIdentity(this.$store, cloudState.activePrinterId),
      printerName: shownPrinterName((this.$store.getters['config/getDisplayName'] as string | undefined) ?? '', this.$route?.params?.printer) || 'this printer',
      jobId: this.jobOn ? `${running?.job_id ?? ''}|${stats?.filename ?? ''}` : null,
      elapsed: stats?.print_duration
    }
  }

  /** Stop print, asked first, and sent only for the job that was asked about, by a person who may still control that printer. */
  async stopPrint () {
    if (!this.controlReady || !this.jobOn) return
    const target = this.panelTarget
    const asked = this.onScreen()
    const ok = await this.$confirm(
      "The print stops and can't be picked up again. What has printed stays on the plate: take it off before the next print.",
      { title: 'Cancel this print?', buttonTrueText: 'Cancel the print', buttonFalseText: 'Keep printing', danger: true }
    )
    if (!ok) return
    const bound = checkBound(asked, this.onScreen())
    if (!bound.ok) {
      EventBus.$emit(bound.line, { type: 'warning' })
      return
    }
    if (target !== this.panelTarget || !this.controlReady || !this.jobOn) return
    SocketActions.printerPrintCancel()
    this.addConsoleEntry('CANCEL_PRINT')
  }

  upload () {
    EventBus.bus.$emit('upload-file')
  }
}
</script>

<style lang="scss" scoped>
  .ov-actions {
    display: flex;
    gap: 8px;
  }

  .ov-actions__btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 16px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text) !important;
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;

    .v-icon {
      color: inherit !important;
    }

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .ov-actions__btn--primary {
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, #00201e) !important;
  }

  .ov-actions__btn--danger {
    background: color-mix(in srgb, var(--m3d-danger) 16%, transparent);
    color: var(--m3d-danger) !important;
  }
</style>
