<template>
  <m3-dialog
    :value="open"
    :eyebrow="eyebrow"
    :title="dialog.title || 'The printer is asking'"
    max-width="460"
    content-class="printer-prompt"
    data-tid="printer-prompt"
    @close="open = false"
  >
    <template v-for="(item, index) in dialog.items">
      <p
        v-if="item.type === 'text'"
        :key="`item-${index}`"
        class="m3-dlg__text printer-prompt__text"
      >
        {{ item.text }}
      </p>
      <button
        v-else-if="item.type === 'button'"
        :key="`item-${index}`"
        v-command-press
        type="button"
        class="cbtn cbtn--wide"
        :class="tint(item.color)"
        :disabled="locked(item)"
        :data-tid="`printer-prompt-item-${index}`"
        @click="handleClick(item, $event)"
      >
        {{ item.text }}
      </button>
    </template>

    <p
      v-if="!commandControlAvailable"
      class="m3-dlg__text"
      data-tid="printer-prompt-locked"
    >
      {{ noControlReason }}
    </p>

    <p
      v-if="commandRefusal"
      class="m3-dlg__text"
      role="alert"
    >
      {{ commandRefusal }}
    </p>
    <template
      v-if="dialog.footerButtons.length"
      #actions
    >
      <button
        v-for="(button, index) in dialog.footerButtons"
        :key="`button-${index}`"
        v-command-press
        type="button"
        class="cbtn"
        :class="tint(button.color, true)"
        :disabled="locked(button)"
        :data-tid="`printer-prompt-button-${index}`"
        @click="handleClick(button, $event)"
      >
        {{ button.text }}
      </button>
    </template>
  </m3-dialog>
</template>

<script lang="ts">
import { checkedCommand, hasImmediate } from '@/services/control/checked-command'
import { CHECKING_RIGHTS } from '@/services/muon-ble/granted-role'
import { typedIsStop } from '@/services/print-start/typed'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import TypedCommandsMixin from '@/mixins/typed-commands'
import type { PromptDialog, PromptDialogButton } from '@/store/console/types'
import { printerNameParts } from '@/util/printer-name'
import M3Dialog from '@/components/ui/M3Dialog.vue'

/**
 * A question the printer asks (Klipper's action:prompt, which the M1's
 * macros use: loading filament, a fan error, the plate taken off mid-print),
 * in the redesign's dialog. Its words are the macro's own. ✕, Esc and a
 * click outside end the prompt, as Klipper's prompt_end does.
 */
@Component({ components: { M3Dialog } })
export default class ActionCommandPromptDialog extends Mixins(TypedCommandsMixin) {
  /** Closed on this page only, by somebody who can't answer it: the printer's question stays open. */
  closedHere: PromptDialog | null = null

  get dialog (): PromptDialog {
    return this.$store.state.console.promptDialog as PromptDialog
  }

  get open (): boolean {
    return this.dialog.open && this.closedHere !== this.dialog
  }

  set open (value: boolean) {
    if (value) return
    this.closedHere = this.dialog
    if (this.commandControlAvailable) {
      this.sendGcode('RESPOND TYPE=command MSG="action:prompt_end"')
    }
  }

  get eyebrow (): string {
    const name = printerNameParts((this.$store.getters['config/getDisplayName'] as string) ?? '').name
    return name ? `From ${name}` : 'From the printer'
  }

  /** The macro's colour for a button: primary is the accent, error is red, the rest are plain. */
  tint (color: string | undefined, footer = false): string {
    switch ((color ?? (footer ? 'primary' : '')).toLowerCase()) {
      case 'primary': return 'cbtn--primary'
      case 'error': return 'cbtn--danger'
      case 'warning': return 'cbtn--warn'
      default: return ''
    }
  }

  @Watch('dialog')
  clearRefusal () { this.commandRefusal = '' }

  locked (button: PromptDialogButton) {
    const command = button.command || button.text
    if (this.commandControlAvailable || typedIsStop(command)) return false
    return this.noControlReason !== CHECKING_RIGHTS || !hasImmediate(this.$store.state.printer?.printer, command, button.text)
  }

  handleClick (button: PromptDialogButton, event?: Event) {
    const command = button.command || button.text
    if (typedIsStop(command)) return this.sendGcode(command)
    this.commandRefusal = ''
    const dialog = this.dialog
    return checkedCommand(this, command, {
      event,
      prompt: button.text,
      current: () => !dialog || (dialog.open && dialog !== this.closedHere && dialog === this.dialog &&
        command === (button.command || button.text) && (dialog.items.includes(button as PromptDialog['items'][number]) || dialog.footerButtons.includes(button)))
    })
  }
}
</script>

<style lang="scss" scoped>
  .printer-prompt__text {
    color: var(--m3d-text);
  }
</style>
