import { afterEach, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuetify from 'vuetify'
import App from '@/App.vue'
import M3Confirm from '@/components/ui/M3Confirm.vue'

// KAN-13215: under a dialog Tab stays inside it, so the shortcut is the keyboard's way to the stop.
Vue.use(Vuetify)

let dialog: any
let listener: (event: KeyboardEvent) => void
afterEach(() => {
  window.removeEventListener('keydown', listener, true)
  dialog?.$destroy()
  document.body.innerHTML = ''
})

it('Ctrl+Shift+E reaches the app from inside an open dialog, and sends the stop', async () => {
  const app = document.createElement('div')
  app.setAttribute('data-app', 'true')
  document.body.appendChild(app)
  dialog = new (M3Confirm as any)({ vuetify: new Vuetify(), propsData: { message: 'Sure?', title: 'A question', persistent: true } })
  app.appendChild(dialog.$mount().$el)
  await new Promise(resolve => setTimeout(resolve, 50))

  const context = { enableKeyboardShortcuts: true, connection: { stale: false }, foreignPrinterRoute: false, $route: { path: '/' }, emergencyStop: vi.fn() }
  listener = event => (App as any).options.methods.onStopKey.call(context, event)
  window.addEventListener('keydown', listener, true)

  const inside = document.querySelector('.v-dialog button') as HTMLElement
  expect(inside).not.toBeNull()
  inside.focus()
  inside.dispatchEvent(new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
  expect(context.emergencyStop).toHaveBeenCalledTimes(1)
})
