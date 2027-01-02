import { enableAutoDestroy, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import VueRouter from 'vue-router'
import Vue from 'vue'
import NewPrinter from '../NewPrinter.vue'
import { resetSetupState, setLocal, setupState } from '@/services/muon-setup/state'

// With the set-up's own client, whose listener on coming back ends a read already under way.
vi.mock('@/services/muon-setup/route', async importOriginal => ({ ...await importOriginal<object>(), resolveSetupRoute: async () => ({ kind: 'origin', suffix: '8987' }) }))
vi.mock('@/services/muon-setup/arrival', async importOriginal => ({ ...await importOriginal<object>(), moveToNormalPage: async () => false }))

Vue.use(VueRouter)
enableAutoDestroy(afterEach)
afterEach(() => { vi.unstubAllGlobals(); resetSetupState() })

it('a page that started the set-up and saw it end is judged anew on coming back', async () => {
  let state: object = { rev: 1, state: 'in_progress', cursor: 'finish', driver: null, op: null, printer: { name: 'Mallow', display: 'Mallow · 8987' }, steps: { language: { status: 'done' } } }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: state }))))
  vi.stubGlobal('WebSocket', class { close () {} send () {} })
  const wrapper = mount(NewPrinter, { propsData: { id: '8987' }, router: new VueRouter(), mocks: { $t: (key: string) => key }, stubs: { SetupStage: true, SetupWifiSteps: true, FrameIcon: true, BluetoothSetupDialog: true, VProgressCircular: true, StopOctagon: true } })
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()
  }
  await settle()
  await (wrapper.vm as any).start()
  setLocal({ droveSetup: true })
  await settle()
  state = { ...state, rev: 2, state: 'complete' }
  await (wrapper.vm as any).client.get()
  await settle()
  expect(setupState.state?.state).toBe('complete')
  expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)

  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(true)
})
