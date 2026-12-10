<template>
  <div
    class="reset-printers"
    data-tid="reset-printers"
  >
    <!-- 2.22e: the old card of a printer that was reset and is not in this account now. -->
    <section
      v-if="oldCards.length"
      class="reset-printers__cards"
      data-tid="reset-old-cards"
    >
      <article
        v-for="note in oldCards"
        :key="note.printerId"
        class="reset-card"
        :data-tid="`reset-card-${note.printerId}`"
      >
        <div class="reset-card__text">
          <span class="reset-card__name">{{ note.prevName }}</span>
          <span class="reset-card__line">{{ oldLine(note) }}</span>
        </div>
        <tone-pill
          tone="off"
          :dot="false"
        >
          Reset
        </tone-pill>
        <button
          type="button"
          class="btn btn--sm reset-card__forget"
          data-tid="reset-forget"
          @click="forget(note)"
        >
          Forget
        </button>
      </article>
    </section>

    <!-- Forget with Undo: the console is asked once the few seconds are up. -->
    <div
      v-if="forgetting"
      class="reset-snack"
      role="status"
      data-tid="reset-undo"
    >
      <span>Forgot {{ forgetting.prevName }}.</span>
      <button
        type="button"
        class="btn btn--sm"
        data-tid="reset-undo-button"
        @click="undo"
      >
        Undo
      </button>
    </div>

    <!-- 2.22h: once, after the printer is set up again. -->
    <div
      v-if="toast"
      class="reset-snack reset-toast"
      role="status"
      data-tid="reset-toast"
    >
      <span>{{ toast.text }}</span>
      <button
        type="button"
        class="btn btn--sm btn--primary"
        data-tid="reset-toast-open"
        @click="openToast"
      >
        Open
      </button>
      <button
        type="button"
        class="btn btn--sm"
        aria-label="Dismiss"
        data-tid="reset-toast-close"
        @click="toast = null"
      >
        ×
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import TonePill from '@/components/printers/TonePill.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { visibleInterval } from '@/util/visible-interval'
import {
  forgetResetNote,
  loadResetNotes,
  markToastShown,
  noteSeenBack,
  oldCardLine,
  resetState,
  restoreResetNote,
  toastShown,
  toastText,
  type ResetNote
} from '@/services/muon-setup/reset'

const UNDO_MS = 6000
const TOAST_MS = 12000
const KEEP_S = 30 * 86_400

/**
 * Frames 2.22e and 2.22h on the Printers page, as one mount.
 *
 * - 2.22e: "Newt · Reset · Reset on 8 Dec · no longer in your account · Forget"
 *   for a note whose printer is not in the account and is not shown as a New
 *   printer now (that is 2.22c). Forget asks the console after a few seconds,
 *   and Undo in that time cancels it.
 * - 2.22h: once, "Newt was reset and is now Heron [Open]", when a note's printer
 *   is in the account again. The card's "was Newt" is `withWasTag`.
 *
 * Nothing shows without notes, which the console sends only to those who could
 * see the printer.
 */
@Component({ components: { TonePill } })
export default class ResetPrinters extends Vue {
  /** Endpoint ids of the printers shown as New now. */
  @Prop({ type: Array, default: () => [] })
  readonly newIds!: string[]

  hidden: string[] = []
  forgetting: ResetNote | null = null
  toast: { text: string, printerId: string } | null = null
  private undoTimer: ReturnType<typeof setTimeout> | null = null
  private toastTimer: ReturnType<typeof setTimeout> | null = null
  private stopPolling: (() => void) | null = null

  get inAccount (): Set<string> {
    return new Set(cloudState.printers.map(p => p.id))
  }

  get oldCards (): ResetNote[] {
    const t = Math.floor(Date.now() / 1000)
    return resetState.notes.filter(n =>
      !this.inAccount.has(n.printerId) &&
      !this.newIds.includes(n.printerId) &&
      !this.hidden.includes(n.printerId) &&
      n.resetAt + KEEP_S > t)
  }

  oldLine (note: ResetNote): string {
    return oldCardLine(note)
  }

  forget (note: ResetNote) {
    this.settleForget()
    this.hidden = [...this.hidden, note.printerId]
    this.forgetting = note
    this.undoTimer = setTimeout(() => this.settleForget(), UNDO_MS)
  }

  undo () {
    if (this.undoTimer) clearTimeout(this.undoTimer)
    this.undoTimer = null
    const note = this.forgetting
    this.forgetting = null
    if (note) this.hidden = this.hidden.filter(id => id !== note.printerId)
  }

  /** The few seconds are up (or another Forget came): the console is asked. */
  private settleForget () {
    if (this.undoTimer) clearTimeout(this.undoTimer)
    this.undoTimer = null
    const note = this.forgetting
    this.forgetting = null
    if (!note) return
    forgetResetNote(note.printerId).then(done => {
      // Not forgotten: the card comes back, and Forget can be tried again.
      if (!done) {
        restoreResetNote(note)
        this.hidden = this.hidden.filter(id => id !== note.printerId)
      }
    })
  }

  /** Notes whose printer is in the account again: the card's tag starts, and the toast shows once. */
  @Watch('inAccount', { immediate: true })
  @Watch('resetNotes')
  checkBack () {
    for (const note of resetState.notes) {
      const printer = cloudState.printers.find(p => p.id === note.printerId)
      if (!printer) continue
      const first = noteSeenBack(note)
      if (first && !toastShown(note)) {
        markToastShown(note)
        this.toast = { text: toastText(note, printer.name), printerId: note.printerId }
        if (this.toastTimer) clearTimeout(this.toastTimer)
        this.toastTimer = setTimeout(() => { this.toast = null }, TOAST_MS)
      }
    }
  }

  get resetNotes (): ResetNote[] {
    return resetState.notes
  }

  openToast () {
    const id = this.toast?.printerId
    this.toast = null
    if (id) this.$emit('open', id)
  }

  created () {
    loadResetNotes()
    this.stopPolling = visibleInterval(() => { loadResetNotes() }, 30000)
  }

  beforeDestroy () {
    if (this.stopPolling) this.stopPolling()
    if (this.undoTimer) clearTimeout(this.undoTimer)
    if (this.toastTimer) clearTimeout(this.toastTimer)
    // A Forget in its few seconds is still done.
    this.settleForget()
  }
}
</script>

<style lang="scss" scoped>
.reset-printers__cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0 0 16px;
}

.reset-card {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 8px 16px;
  border: 1px solid var(--m3d-border);
  border-radius: 12px;
  background: var(--m3d-surface);
  color: var(--m3d-text-muted);
}

.reset-card__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.reset-card__name {
  color: var(--m3d-text);
  font-weight: 600;
}

.reset-card__line {
  font-size: 12.5px;
  line-height: 18px;
}

.reset-card__forget,
.reset-snack .btn {
  min-height: 44px;
  min-width: 44px;
}

.reset-snack {
  position: fixed;
  bottom: 16px;
  left: 50%;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 12px;
  width: max-content;
  max-width: calc(100vw - 24px);
  padding: 8px 8px 8px 16px;
  transform: translateX(-50%);
  border: 1px solid var(--m3d-border-strong);
  border-radius: 12px;
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
}

.reset-snack > span {
  flex: 1;
  min-width: 0;
}

.reset-toast {
  bottom: 72px;
}
</style>
