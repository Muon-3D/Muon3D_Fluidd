<template>
  <report-sheet
    v-if="payload"
    :key="openId"
    :value="open"
    :payload="payload"
    @close="close"
    @sent="onSent"
  />
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import ReportSheet from './ReportSheet.vue'
import { EventBus } from '@/eventBus'
import { cloudState } from '@/services/muon-cloud/state'
import type { PrinterRef } from '@/services/reports/logs'
import type { SendReportPayload } from '@/services/reports/types'

type Resolved = SendReportPayload & { printer: PrinterRef | null }

/**
 * Mounted once in App.vue, only with VITE_CONTROL_REPORTS on (SPEC 5.3). Listens for `send-report` on the event bus and
 * opens one sheet for it; a second event while the sheet is open is ignored. When the report is filed it tells the
 * opener with `report-sent`, so an error card can say "Report sent".
 */
@Component({ components: { ReportSheet } })
export default class ReportSheetHost extends Vue {
  payload: Resolved | null = null
  open = false
  openId = 0
  private clearTimer: ReturnType<typeof setTimeout> | null = null

  created () {
    EventBus.bus.$on('send-report', this.onSendReport)
  }

  beforeDestroy () {
    EventBus.bus.$off('send-report', this.onSendReport)
    if (this.clearTimer) clearTimeout(this.clearTimer)
  }

  /** The printer in context: the one given, none when `null`, else the one Control is connected to. */
  printerFor (payload: SendReportPayload): PrinterRef | null {
    if (payload.printer !== undefined) return payload.printer
    const state = this.$store.state
    if (!state.socket?.open || !state.config?.apiUrl) return null
    return {
      id: cloudState.activePrinterId,
      name: this.$store.getters['config/getDisplayName'] as string,
      apiUrl: state.config.apiUrl as string
    }
  }

  onSendReport (payload: SendReportPayload) {
    if (this.open) return
    if (this.clearTimer) clearTimeout(this.clearTimer)
    this.payload = { ...payload, printer: this.printerFor(payload) }
    this.openId++
    this.open = true
  }

  close () {
    this.open = false
    // The sheet's leave transition is 255 ms; the payload goes after it.
    this.clearTimer = setTimeout(() => { if (!this.open) this.payload = null }, 400)
  }

  onSent (done: { number: string }) {
    EventBus.bus.$emit('report-sent', { number: done.number, source: this.payload?.source, area: this.payload?.area })
  }
}
</script>
