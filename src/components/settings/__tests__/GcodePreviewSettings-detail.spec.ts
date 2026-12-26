import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearSlow, isSlow, markSlow, slowClears, wantsSimple } from '@/services/m1-3d/slow-graphics'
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
  clearSlow()
  setModelSetting('detail', 'auto')
})

describe('the line under the Detail setting', () => {
  it('says nothing while nothing overrides the setting', () => {
    expect(note(mount()).exists()).toBe(false)
  })

  it('says why after a frame went over budget', async () => {
    const w = mount()
    markSlow()
    await w.vm.$nextTick()
    expect(note(w).text()).toContain('was slowing the page. Choose High to try')
  })

  it('High, also chosen again, clears the mark and the detailed model is chosen; a later slow frame marks it again', async () => {
    setModelSetting('detail', 'high')
    markSlow()
    const w = mount()
    expect(wantsSimple(null, false, isSlow())).toBe(true)
    const before = slowClears()

    choose(w, 'high')
    await w.vm.$nextTick()
    expect(isSlow()).toBe(false)
    expect(slowClears()).toBe(before + 1)
    expect(wantsSimple(null, false, isSlow())).toBe(false)
    expect(note(w).exists()).toBe(false)

    markSlow()
    await w.vm.$nextTick()
    expect(isSlow()).toBe(true)
    expect(note(w).text()).toContain('Choose High again')
  })

  it('another choice leaves the mark', () => {
    markSlow()
    choose(mount(), 'auto')
    expect(isSlow()).toBe(true)
  })

  it('on software graphics High stays simple and says why', async () => {
    graphics.software = true
    const w = mount()
    choose(w, 'high')
    await w.vm.$nextTick()
    expect(modelSettings.detail).toBe('high')
    expect(wantsSimple(null, true, isSlow())).toBe(true)
    expect(note(w).text()).toBe('This computer has no graphics support, so the simple model is used.')
  })
})
