import type Vue from 'vue'
import i18n from '@/plugins/i18n'
import './keyField.css'

// Safari looks at both names when deciding whether to offer a new account password.
export function keyLabel (ssid?: string) {
  return (ssid && !/pass/i.test(ssid) ? i18n.t('app.wifi.key_for', { ssid }) : i18n.t('app.wifi.key')).toString()
}

export function keyField (shown: boolean, ssid?: string) {
  const label = keyLabel(ssid)
  return { label, ...keyInput(shown, label) }
}

/** Native inputs and Vuetify both put these attributes on the input itself. */
export function keyInput (shown: boolean, label: string) {
  const masked = !shown && typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-security', 'disc')
  return {
    type: shown || masked ? 'text' : 'password',
    'data-wifi-key': shown ? 'shown' : 'hidden',
    'aria-label': `${label}, ${shown ? 'shown' : 'hidden'}`,
    autocomplete: 'off',
    autocapitalize: 'none',
    autocorrect: 'off',
    spellcheck: 'false',
    inputmode: 'text'
  } as const
}

/** A page entering the back/forward cache need not destroy Vue or flush its pending DOM updates. */
export function clearOnLeave (vm: Vue, clear: () => void) {
  const leave = () => {
    clear()
    // Vuetify dialogs can be mounted outside vm.$el.
    const root = vm.$el.isConnected ? document : vm.$el
    root.querySelectorAll<HTMLInputElement>('input[data-wifi-key]').forEach(input => { input.value = '' })
  }
  window.addEventListener('pagehide', leave)
  vm.$once('hook:beforeDestroy', () => {
    window.removeEventListener('pagehide', leave)
    clear()
  })
}
