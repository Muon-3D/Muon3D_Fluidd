<template>
  <m3-dialog
    :value="!!question"
    title="Is the plate empty?"
    :max-width="380"
    :closable="false"
    persistent
    data-tid="print-confirm"
  >
    <template v-if="question">
      <p data-tid="print-confirm-line">
        Everything is in place. <b>{{ question.file }}</b>
      </p>
      <p
        v-if="refused"
        role="alert"
        data-tid="print-confirm-refused"
      >
        {{ refused }}
      </p>
    </template>

    <template
      v-if="mayAnswer"
      #actions
    >
      <button
        type="button"
        class="cbtn cbtn--ghost"
        data-tid="print-confirm-cancel"
        @click="cancel"
      >
        Cancel
      </button>
      <button
        type="button"
        class="cbtn cbtn--primary"
        :disabled="sending"
        data-tid="print-confirm-start"
        @click="start"
      >
        Start printing
      </button>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import { SocketActions } from '@/api/socketActions'
import { httpClientActions } from '@/api/httpClientActions'
import { cloudState } from '@/services/muon-cloud/state'
import { cloudControlBlocked } from '@/components/printers/home-card-menu'
import { EventBus } from '@/eventBus'

export const NOT_CONFIRMED_LINE = "The print didn't start: nobody confirmed that the plate is empty."

interface Gate {
  state?: string
  file?: string | null
  confirm_id?: string | null
}

/**
 * The printer's question after a wait (KAN-13018): a print whose missing part
 * was fitted starts only on a yes to this question. It is never answered for
 * the person: no timer, nothing preselected, and the yes carries the id of the
 * question that was on the screen.
 */
@Component({ components: { M3Dialog } })
export default class PrintConfirmDialog extends Vue {
  sending = false
  refused = ''

  get gate (): Gate | null {
    return this.$store.state.printer.printer.m1_machine?.gate ?? null
  }

  get question (): { id: string, file: string } | null {
    const gate = this.gate
    if (gate?.state !== 'confirm' || !gate.confirm_id) return null
    return { id: gate.confirm_id, file: (gate.file ?? '').split('/').pop() ?? '' }
  }

  /** A viewer sees the question; only someone who may start a print answers it. */
  get mayAnswer (): boolean {
    return !cloudControlBlocked(cloudState.printers.find(p => p.id === cloudState.activePrinterId))
  }

  /** Why the print ended, when nobody answered in time. */
  get timedOut (): boolean {
    const stats = this.$store.state.printer.printer.print_stats
    return stats?.state === 'error' && String(stats.message ?? '').startsWith('Not ready to print after')
  }

  @Watch('question')
  onQuestion (now: { id: string } | null, before: { id: string } | null) {
    if (now?.id === before?.id) return
    this.refused = ''
    this.sending = false
  }

  @Watch('timedOut')
  onTimedOut (timedOut: boolean) {
    if (timedOut) EventBus.$emit(NOT_CONFIRMED_LINE, { type: 'warning', timeout: 0 })
  }

  async start () {
    const question = this.question
    if (!question || this.sending) return
    this.sending = true
    this.refused = ''
    try {
      await httpClientActions.post('/printer/print/confirm', { id: question.id })
    } catch (error) {
      // The printer's own sentence, as it is ("That question is no longer open…").
      const data = (error as { response?: { data?: { error?: { message?: string } } } }).response?.data
      this.refused = data?.error?.message || "The printer didn't answer. Check the printer, then try again."
      this.sending = false
    }
  }

  cancel () {
    SocketActions.printerPrintCancel()
  }
}
</script>
