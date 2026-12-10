/**
 * A page that draws the connection components alone (KAN-9361, 9362, 9364), so
 * Playwright can photograph each state of our build. It never reads the storyboard
 * frames. Not part of the app: only vite's e2e server serves it, at
 * /e2e/connection-ui/harness.html.
 *
 *   ?c=submenu|page|connection-page|banner|notice  &state=2.16a  &theme=dark|light
 */
import '@/scss/global.scss'
import Vue from 'vue'
import VueRouter from 'vue-router'
import vuetify from '@/plugins/vuetify'
import { applyUiStyle } from '@/util/ui-style'
import ConnectionSubmenu from '@/components/connection/ConnectionSubmenu.vue'
import LostConnectionBanner from '@/components/connection/LostConnectionBanner.vue'
import BluetoothUnavailableNotice from '@/components/connection/BluetoothUnavailableNotice.vue'
import PrinterConnectionPage from '@/components/connection/PrinterConnectionPage.vue'
import { FRAME_STATES } from '@/components/connection/__tests__/states'

const q = new URLSearchParams(location.search)
const dark = q.get('theme') !== 'light'
const kind = q.get('c') ?? 'submenu'
const state = FRAME_STATES[q.get('state') ?? '2.16a']

Vue.use(VueRouter)
applyUiStyle('glass')
vuetify.framework.theme.dark = dark
document.body.style.margin = '0'

const log: string[] = ((window as unknown as { events: string[] }).events = [])
const say = (name: string) => (payload?: unknown) => log.push(`${name} ${JSON.stringify(payload ?? null)}`)

new Vue({
  vuetify,
  router: new VueRouter({ mode: 'abstract', routes: [{ path: '/', component: { render: () => null } }] }),
  render (h) {
    const body = kind === 'banner'
      ? h(LostConnectionBanner, { props: { route: 'lan', secondsLeft: 3, next: 'cloud', then: 'ble' }, style: 'width:420px' })
      : kind === 'notice'
        ? h(BluetoothUnavailableNotice, { on: { close: say('close'), 'get-app': say('get-app') } })
        : kind === 'connection-page'
          ? h(PrinterConnectionPage, { props: { name: state.name ?? 'Workshop M1', facts: state.facts }, on: { action: say('action'), prefer: say('prefer') } })
          : h(ConnectionSubmenu, {
            props: { name: state.name ?? 'Workshop M1', facts: state.facts, sharedBy: state.sharedBy, variant: kind === 'page' ? 'page' : 'menu' },
            on: { action: say('action'), prefer: say('prefer') },
            style: kind === 'page' ? 'width:480px' : ''
          })
    return h('div', { class: ['v-application', dark ? 'theme--dark' : 'theme--light'], style: 'min-height:100vh' }, [
      h('div', { class: 'v-application--wrap', style: 'padding:24px;background:var(--m3d-bg);min-height:100vh' }, [
        h('div', { attrs: { 'data-tid': 'subject' }, style: 'display:inline-block;max-width:100%' }, [body])
      ])
    ])
  }
}).$mount('#app')
