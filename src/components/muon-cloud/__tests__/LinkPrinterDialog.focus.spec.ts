import Vue from 'vue'
import Vuetify from 'vuetify'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LinkPrinterDialog from '../LinkPrinterDialog.vue'

vi.mock('@/services/muon-cloud/discovery', async () => {
  const actual = await vi.importActual<typeof import('@/services/muon-cloud/discovery')>('@/services/muon-cloud/discovery')
  return {
    ...actual,
    discoverPrinters: vi.fn().mockResolvedValue(undefined),
    refreshLinkStates: vi.fn().mockResolvedValue(undefined),
    refreshCloudNearby: vi.fn().mockResolvedValue(undefined)
  }
})

Vue.use(Vuetify)

/** The real v-dialog (no stub): it moves its content to the app root, outside the component's own element. */
describe('LinkPrinterDialog code field with the real dialog', () => {
  let app: HTMLElement
  let host: HTMLElement

  beforeEach(() => {
    app = document.createElement('div')
    app.setAttribute('data-app', 'true')
    document.body.appendChild(app)
    host = document.createElement('div')
    document.body.appendChild(host)
  })
  afterEach(() => { app.remove(); host.remove() })

  it('a letter keeps the focus on the code field and the value as it was', async () => {
    const wrapper = mount(LinkPrinterDialog, {
      vuetify: new Vuetify(),
      attachTo: host,
      propsData: { value: true },
      stubs: { AppBtn: true }
    })
    await wrapper.vm.$nextTick()
    await new Promise(resolve => setTimeout(resolve, 50))
    const field = () => document.querySelector<HTMLInputElement>('input[data-tid="link-code-input"]')!
    expect(field()).not.toBeNull()
    // Proof the content lives outside the component's element, which is what the old lookup missed.
    expect(wrapper.element.contains(field())).toBe(false)

    field().focus()
    field().value = '123'
    field().dispatchEvent(new Event('input'))
    await wrapper.vm.$nextTick()
    expect(field().value).toBe('123')

    field().value = '123x'
    field().dispatchEvent(new Event('input'))
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(field().value).toBe('123')
    expect(document.activeElement).toBe(field())
    wrapper.destroy()
  })
})
