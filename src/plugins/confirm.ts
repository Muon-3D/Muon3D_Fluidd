import type { PluginObject, VueConstructor } from 'vue'
import type Vuetify from 'vuetify/lib'
import type VueI18n from 'vue-i18n'
import M3Confirm from '@/components/ui/M3Confirm.vue'
import type { PreprintOptions } from '@/services/jobs/preprint'

/**
 * What `$confirm` asks. `title` is the question, `message` (the first
 * argument) what will happen, and `buttonTrueText` the button that does it
 * ("Delete", "Restart"). `danger` makes that button red: for what can't be
 * undone or stops the printer. `color` and `icon` are vuetify-confirm's and
 * are ignored: the redesign's dialogs have neither.
 */
export interface ConfirmOptions {
  title?: string;
  eyebrow?: string;
  buttonTrueText?: string;
  buttonFalseText?: string;
  danger?: boolean;
  stopOrCool?: boolean;
  /** On a phone too, the answer that does nothing comes first (on top). */
  safeFirst?: boolean;
  persistent?: boolean;
  /** Handed a way to close the dialog, which then answers false. */
  dismiss?: (close: () => void) => void;
  width?: number;
  /** A print starts: the button stays off until the plate check is ticked. */
  plateCheck?: boolean;
  /** A print starts: the three-item pre-print checklist (R-152). Wins over plateCheck. */
  preprint?: PreprintOptions | null;
  /** A print starts and the printer says the plate needs confirming: shows the plate-clear notice inline (CT-14). */
  plateNotice?: { managed: boolean } | null;
  /**
   * A print starts and the printer can film it: a "Film it" switch under the
   * message. `on` is what the printer's Timelapse settings say now; `set` is
   * called with the switch's value, only when it changed, when the answer is yes.
   */
  film?: { on: boolean, line: string, set: (on: boolean) => unknown };
  color?: string;
  icon?: string;
}

export type Confirm = (message: string, options?: ConfirmOptions) => Promise<boolean>

declare module 'vue/types/vue' {
  interface Vue {
    $confirm: Confirm;
  }
}

/**
 * `this.$confirm(message, options)`: the redesign's confirm dialog
 * (M3Confirm), in place of vuetify-confirm's. It resolves true for the
 * button that does it, and false for Cancel, ✕, Esc and a click outside.
 */
export const ConfirmPlugin: PluginObject<{ vuetify: Vuetify, i18n?: VueI18n }> = {
  install (Vue: VueConstructor, options) {
    const vuetify = options?.vuetify
    const i18n = options?.i18n

    const confirm: Confirm = (message, opts = {}) => new Promise<boolean>(resolve => {
      const props: ConfirmOptions = { ...opts }
      delete props.color
      delete props.icon
      delete props.dismiss
      const container = document.querySelector('[data-app=true]') || document.body
      const dialog = new M3Confirm({ vuetify, i18n, propsData: { ...props, message } })
      dialog.$on('result', (value: boolean) => {
        resolve(value)
        dialog.$destroy()
        dialog.$el.remove()
      })
      container.appendChild(dialog.$mount().$el)
      opts.dismiss?.(() => { dialog.$emit('result', false) })
    })

    Vue.prototype.$confirm = confirm
  }
}
