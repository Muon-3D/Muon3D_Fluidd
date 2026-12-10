import { describe, expect, it, vi } from 'vitest'
import Vuetify from 'vuetify'
import { createLocalVue, mount } from '@vue/test-utils'
import Vue from 'vue'
import VueRouter from 'vue-router'
import store from '@/store'

vi.mock('@/services/foreign-printers/live', () => ({
  liveForeign: { records: [], status: {} },
  loadForeign: vi.fn(async () => {}),
  connectAll: vi.fn(async () => {}),
  forget: vi.fn(async () => {})
}))

const { default: Printers } = await import('../Printers.vue')

Vue.use(Vuetify)

describe('Printers status chips', () => {
  it('says so when the active chip matches nothing, and Show all brings every printer back', async () => {
    const localVue = createLocalVue()
    localVue.use(VueRouter)
    const router = new VueRouter({ mode: 'abstract', routes: [] })
    const tile = {
      key: 'foreign:idle-one',
      name: 'Idle One',
      label: 'Ready',
      tone: 'ok',
      state: 'ready',
      detail: 'Ready',
      entry: { key: 'foreign:idle-one', name: 'Idle One', foreign: { record: { id: 'idle-one', kind: 'octoprint', name: 'Idle One', host: '192.168.1.9', via: 'direct', formFactor: 'bed-slinger', credentialsRef: null, addedAt: 0 }, status: null } }
    }
    const app = document.createElement('div')
    app.setAttribute('data-app', 'true')
    document.body.appendChild(app)
    const wrapper = mount(Printers, {
      localVue,
      router,
      vuetify: new Vuetify(),
      attachTo: app,
      computed: {
        page: () => ({ welcome: false, other: [tile], groups: [], found: [], cloud: [], local: [], counts: { printers: 1, printing: 0, ready: 1, needsYou: 0, offline: 0, found: 0 } }),
        isMobileViewport: () => false
      },
      mocks: { $confirm: vi.fn(async () => true), $store: store },
      stubs: { 'router-link': true, 'frame-icon': true, 'deletion-notice': true }
    })
    try {
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-tid="printers-none"]').exists()).toBe(false)

      ;(wrapper.vm as unknown as { statusFilter: string }).statusFilter = 'printing'
      await wrapper.vm.$nextTick()
      const none = wrapper.find('[data-tid="printers-none"]')
      expect(none.exists()).toBe(true)
      expect(none.text()).toContain('No printers match this filter.')

      await none.find('a').trigger('click')
      await wrapper.vm.$nextTick()
      expect((wrapper.vm as unknown as { statusFilter: string }).statusFilter).toBe('all')
      expect(wrapper.find('[data-tid="printers-none"]').exists()).toBe(false)
    } finally {
      wrapper.destroy()
      document.body.innerHTML = ''
    }
  })
})
