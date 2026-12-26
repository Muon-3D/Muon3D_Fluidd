import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { modelSettings, setModelSetting } from '@/services/m1-3d/device-settings'

const graphics = vi.hoisted(() => ({ software: false }))
vi.mock('@/services/m1-3d/slow-graphics', async importActual => ({
  ...await importActual<typeof import('@/services/m1-3d/slow-graphics')>(),
  softwareGraphics: () => graphics.software
}))

const { default: GcodePreviewSettings } = await import('../GcodePreviewSettings.vue')

function mount () {
  const $store = {
    state: { config: { apiUrl: '', uiSettings: { general: {}, gcodePreview: { flip: {} } } } },
    getters: {},
    dispatch: vi.fn()
  }
  const $rules = { required: () => true, numberValid: () => true, numberGreaterThan: () => () => true }
  return shallowMount(GcodePreviewSettings, { mocks: { $store, $rules, $t: (k: string) => k, $tc: (k: string) => k } })
}
type Settings = { set: (key: 'detail', value: string) => void }
const choose = (w: ReturnType<typeof mount>, detail: string) => (w.vm as unknown as Settings).set('detail', detail)
const note = (w: ReturnType<typeof mount>) => w.find('[data-tid="model-detail-note"]')

afterEach(() => {
  graphics.software = false
  setModelSetting('detail', 'auto')
})

describe('the line under the Detail setting', () => {
  it('says nothing on a computer with a graphics chip, whatever is chosen', async () => {
    const w = mount()
    for (const detail of ['auto', 'high', 'low'] as const) {
      choose(w, detail)
      await w.vm.$nextTick()
      expect(modelSettings.detail).toBe(detail)
      expect(note(w).exists()).toBe(false)
    }
  })

  it('says how the view is drawn on one without', async () => {
    graphics.software = true
    const w = mount()
    await w.vm.$nextTick()
    expect(note(w).text()).toContain('no graphics chip')
  })
})
