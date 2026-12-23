import Vue from 'vue'
import { Component, Mixins } from 'vue-property-decorator'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FilesMixin from '../files'
import { clearRemoteThumbnails } from '@/services/jobs/thumbnail'
import { MANAGED_API_URL, WT_API_URL } from '@/services/muon-cloud/origin'

const flushPromises = () => new Promise(resolve => setTimeout(resolve))

const META = { thumbnails: [{ width: 32, height: 32, size: 10, relative_path: '.thumbs/gear #2-32x32.png' }] }

/** A print's picture, drawn the way History, the file list and the file menu draw it. */
@Component({
  render (this: any, h) {
    const src = this.getThumbUrl(META, 'gcodes', 'parts', false, 5)
    return h('img', { attrs: src ? { src } : {} })
  }
})
class Picture extends Mixins(FilesMixin) {}

function show (apiUrl: string) {
  const get = vi.fn().mockResolvedValue({ data: new Blob(['png']) })
  const wrapper = mount(Picture, {
    mocks: { $store: { state: { config: { apiUrl } }, getters: {} }, $httpClient: { get } }
  })
  return { wrapper, get }
}

describe('a print\'s picture (KAN-721)', () => {
  const made = vi.fn(() => 'blob:picture')
  Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() })
  afterEach(() => clearRemoteThumbnails())

  it.each([['over Muon3D or Bluetooth', MANAGED_API_URL], ['over WebTransport', WT_API_URL]])('is read through the connection %s, where there is no address to link', async (_, apiUrl) => {
    const { wrapper, get } = show(apiUrl)
    expect(wrapper.attributes('src')).toBeUndefined()
    await flushPromises()
    await Vue.nextTick()
    expect(get).toHaveBeenCalledWith('/server/files/gcodes/parts/.thumbs/gear%20%232-32x32.png', { responseType: 'blob' })
    expect(wrapper.attributes('src')).toBe('blob:picture')
    wrapper.destroy()
  })

  it('is linked by address on the printer\'s own network', async () => {
    const { wrapper, get } = show('http://boxwood.local')
    await flushPromises()
    expect(wrapper.attributes('src')).toContain('http://boxwood.local/server/files/gcodes/parts/.thumbs/gear%20')
    expect(get).not.toHaveBeenCalled()
  })
})
