<template>
  <m3-dialog
    :value="open"
    :title="dialogTitle"
    :eyebrow="dialogEyebrow"
    :tone="danger ? 'danger' : ''"
    :max-width="dialogWidth"
    :persistent="persistent"
    :close-label="cancelText"
    :content-class="preprint ? 'm3-confirm-preprint-frame' : ''"
    data-tid="confirm"
    @close="choose(false)"
  >
    <p
      class="m3-dlg__text"
      data-tid="confirm-message"
    >
      {{ dialogMessage }}
    </p>

    <plate-clear-notice
      v-if="plateNotice"
      inline
      :managed="plateNotice.managed"
    />

    <pre-print-checklist
      v-if="preprint"
      v-model="preprintChecks"
      :wants="preprint.wants"
      :wants-colour="preprint.wantsColour || null"
      :loaded="preprint.loaded"
    />

    <plate-check
      v-else-if="plateCheck"
      v-model="plateClear"
      data-tid="confirm-plate"
    />

    <div
      v-if="film"
      class="m3-confirm__film"
      data-tid="confirm-film"
    >
      <span class="m3-confirm__film-text">
        <b>Film it</b>
        <span>{{ film.line }}</span>
      </span>
      <toggle-switch
        v-model="filmOn"
        label="Film it"
        data-tid="confirm-film-switch"
      />
    </div>

    <template #actions>
      <span
        v-if="preprint"
        :id="hintId"
        class="m3-confirm__hint"
        data-tid="preprint-hint"
      >
        {{ preprintHint }}
      </span>
      <button
        type="button"
        class="cbtn cbtn--ghost"
        data-tid="confirm-cancel"
        @click="choose(false)"
      >
        {{ cancelText }}
      </button>
      <button
        type="button"
        class="cbtn"
        :class="danger ? 'cbtn--danger' : 'cbtn--primary'"
        :disabled="confirmDisabled"
        :aria-describedby="preprint && confirmDisabled ? hintId : undefined"
        data-tid="confirm-ok"
        @click="choose(true)"
      >
        {{ okText }}
      </button>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import M3Dialog from './M3Dialog.vue'
import PlateCheck from './PlateCheck.vue'
import PlateClearNotice from './PlateClearNotice.vue'
import PrePrintChecklist from './PrePrintChecklist.vue'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import { allState, nextPreprintHintId, preprintHint, emptyPreprint, type PreprintKey, type PreprintOptions } from '@/services/jobs/preprint'

/** How long the dialog takes to close before its answer is given. */
export const CLOSE_MS = 220

/**
 * The question behind `$confirm` (plugins/confirm.ts): what will happen, and
 * a button that says it. ✕, Esc, Cancel and a click outside all answer no.
 * The message is text, never HTML: it often holds a file's name. With
 * `plateCheck`, the button stays off until the plate check is ticked. With
 * `preprint`, the three-item pre-print checklist (R-152) is shown instead and
 * the button stays off until all three are ticked.
 */
@Component({ components: { M3Dialog, PlateCheck, PlateClearNotice, PrePrintChecklist, ToggleSwitch } })
export default class M3Confirm extends Vue {
  readonly hintId = nextPreprintHintId()

  @Prop({ type: String, default: '' })
  readonly message!: string

  @Prop({ type: String, default: '' })
  readonly title!: string

  @Prop({ type: String, default: '' })
  readonly eyebrow!: string

  /** What the button that says yes says: what will happen ("Delete", "Restart"). */
  @Prop({ type: String, default: '' })
  readonly buttonTrueText!: string

  @Prop({ type: String, default: '' })
  readonly buttonFalseText!: string

  /** It can't be undone, or it stops the printer: the button is red. */
  @Prop({ type: Boolean })
  readonly danger!: boolean

  @Prop({ type: Boolean })
  readonly persistent!: boolean

  @Prop({ type: Number, default: undefined })
  readonly width?: number

  /** A print starts: ask the plate check (PlateCheck) first. */
  @Prop({ type: Boolean })
  readonly plateCheck!: boolean

  /** A print starts: the three-item pre-print checklist (R-152). Wins over plateCheck. */
  @Prop({ type: Object, default: null })
  readonly preprint!: PreprintOptions | null

  /** The printer wants the plate confirmed: the notice shows inline (CT-14). */
  @Prop({ type: Object, default: null })
  readonly plateNotice!: { managed: boolean } | null

  /** A print the printer can film: the "Film it" switch (see ConfirmOptions.film). */
  @Prop({ type: Object, default: null })
  readonly film!: { on: boolean, line: string, set: (on: boolean) => unknown } | null

  open = true
  plateClear = false
  preprintChecks: Record<PreprintKey, boolean> = emptyPreprint()
  filmOn = false
  answered = false

  /** Class fields run before props are set, so the printer's timelapse setting is read here. */
  created () {
    this.filmOn = !!this.film?.on
  }

  get okText (): string {
    return this.buttonTrueText || 'Continue'
  }

  get cancelText (): string {
    return this.buttonFalseText || 'Cancel'
  }

  get fallbackTitle (): string {
    return this.okText
  }

  get dialogEyebrow (): string {
    return this.preprint ? 'Before you print' : this.eyebrow
  }

  get dialogTitle (): string {
    return this.preprint ? `Check ${this.preprint.printer}, then start` : (this.title || this.fallbackTitle)
  }

  get dialogMessage (): string {
    if (!this.preprint) return this.message
    return [this.preprint.file, this.preprint.estimate, this.preprint.wants].filter(Boolean).join(' · ')
  }

  get dialogWidth (): number {
    return this.width ?? (this.preprint ? 620 : 440)
  }

  get preprintReady (): boolean {
    return allState(this.preprintChecks) === true
  }

  get preprintHint (): string {
    return preprintHint(this.preprintReady, this.okText)
  }

  get confirmDisabled (): boolean {
    if (this.preprint) return !this.preprintReady
    return this.plateCheck && !this.plateClear
  }

  choose (value: boolean) {
    if (this.answered) return
    if (value && this.confirmDisabled) return
    this.answered = true
    if (value && this.film && this.filmOn !== !!this.film.on) this.film.set(this.filmOn)
    this.open = false
    window.setTimeout(() => this.$emit('result', value), CLOSE_MS)
  }
}
</script>

<style lang="scss" scoped>
  .m3-confirm__film {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 12px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
  }

  .m3-confirm__film-text {
    display: flex;
    flex-direction: column;
    gap: 2px;

    span {
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }
</style>

<style lang="scss">
  .m3-confirm__hint {
    margin-right: auto;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
    line-height: 1.35;
  }

  // The print check scrolls inside itself, its title and buttons always in view. Its height is a share of the space
  // its dialog is given, which is less than the screen while the top bar holds STOP (KAN-12698).
  .v-dialog.m3-confirm-preprint-frame {
    display: flex;
    flex-direction: column;

    .m3-dlg {
      min-height: 0;
    }

    .m3-dlg__head,
    .m3-dlg__actions {
      flex: none;
    }

    .m3-dlg__body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;

      > * {
        flex-shrink: 0;
      }
    }
  }

  @media (max-width: 600px) {
    .v-dialog.m3-dlg-frame.m3-confirm-preprint-frame {
      align-self: flex-end;
      width: 100%;
      max-width: 100% !important;
      max-height: calc(100% - 8px) !important;
      margin: 0 !important;
      border-bottom-right-radius: 0 !important;
      border-bottom-left-radius: 0 !important;

      .m3-dlg {
        padding: 18px 16px 16px;
      }

      .m3-dlg__close {
        width: 44px;
        height: 44px;
      }

      .m3-dlg__actions {
        flex-direction: column-reverse;
        align-items: stretch;

        .cbtn {
          width: 100%;
          min-height: 44px;
          height: auto;
        }
      }

      .m3-confirm__hint {
        margin-right: 0;
        text-align: center;
      }
    }
  }

  // A very short screen (a small phone turned sideways) left the print check no height at all: everything around it
  // draws closer, and what there is to tick keeps at least 96 px (KAN-12792).
  @media (max-height: 420px) {
    .v-dialog.m3-confirm-preprint-frame,
    .v-dialog.m3-dlg-frame.m3-confirm-preprint-frame {
      .m3-dlg {
        gap: 6px;
        padding: 8px 14px;
      }

      .m3-dlg__body { min-height: 96px; }

      .m3-dlg__actions {
        flex-flow: row wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;

        .cbtn {
          width: auto;
          min-height: 44px;
        }
      }

      .m3-confirm__hint {
        margin-right: auto;
        text-align: left;
      }
    }
  }
</style>
