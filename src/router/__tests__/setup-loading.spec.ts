import { mount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import { expect, it, vi } from 'vitest'
import router from '@/router'
import { setupState } from '@/services/muon-setup/state'
import newState from '@/services/muon-setup/__tests__/fixtures/state.01-new.json'

it('offers no setup controls until the final knob step arrives', async () => {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let requested!: () => void
  const loading = new Promise<void>(resolve => { requested = resolve })
  vi.doMock('@/components/muon-setup/SetupPressCard.vue', async original => {
    requested()
    await pending
    return original()
  })
  const route = router.options.routes!.find(route => route.name === 'setup')!
  const isolated = new VueRouter({ mode: 'abstract', routes: [route] })
  const start = vi.fn()
  vi.doMock('@/services/muon-setup/client', async original => ({
    ...await original<object>(),
    setupClient: () => ({ start, stop: vi.fn(), options: async () => ({}) })
  }))
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
  setupState.state = JSON.parse(JSON.stringify(newState))
  const page = mount({ template: '<div><router-view /></div>' }, {
    router: isolated,
    stubs: { SetupStop: true, SetupStage: true },
    mocks: { $t: String }
  })
  try {
    const opened = isolated.push('/setup')
    await Promise.race([opened, loading])
    expect(page.find('button, select, a').exists()).toBe(false)
    expect(start).not.toHaveBeenCalled()
    release()
    await opened
    await page.vm.$nextTick()
    expect(start).toHaveBeenCalledOnce()
    expect(page.find('[data-tid=setup-start]').exists()).toBe(true)
  } finally {
    release()
    page.destroy()
    vi.unstubAllGlobals()
    vi.doUnmock('@/components/muon-setup/SetupPressCard.vue')
    vi.doUnmock('@/services/muon-setup/client')
  }
})
