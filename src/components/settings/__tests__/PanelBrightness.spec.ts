import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import PanelBrightness from '../PanelBrightness.vue'

const settle = () => new Promise(resolve => setTimeout(resolve))

function panel (get: () => Promise<unknown>) {
  const config = Vue.observable({ apiUrl: MANAGED_API_URL as string })
  const http = { get: vi.fn(get), post: vi.fn() }
  const view = mount(PanelBrightness, {
    mocks: { $httpClient: http, $store: { state: { config } } }
  })
  return { view, http, config }
}

describe('Panel brightness', () => {
  it('keeps a refused level editable without reporting a save', async () => {
    const { view, http } = panel(async () => ({ data: { brightness: 60, floor_pct: 25 } }))
    await settle()
    http.post.mockRejectedValueOnce({ response: { status: 403 } })
    await view.get('input').setValue('30')
    await view.get('button').trigger('click')
    await settle()
    expect(http.post).toHaveBeenCalledWith('/muon-link/network/display/brightness', { brightness: 30 })
    expect(view.text()).toContain('owner')
    expect(view.get('button').attributes('disabled')).toBeUndefined()
    view.destroy()
  })

  it('ignores a stale level after moving from managed to local', async () => {
    let finish!: (value: unknown) => void
    const { view, config, http } = panel(() => new Promise(resolve => { finish = resolve }))
    http.get.mockResolvedValueOnce({ data: { result: { brightness: 55 } } })
    config.apiUrl = 'http://boxwood.local'
    await settle()
    finish({ data: { brightness: 95 } })
    await settle()
    expect(http.get).toHaveBeenLastCalledWith('/server/aux/display/brightness')
    expect(view.text()).toContain('55%')
    view.destroy()
  })
})
