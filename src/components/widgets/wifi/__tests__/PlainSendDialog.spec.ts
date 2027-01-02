import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlainSendDialog from '../PlainSendDialog.vue'
import { PLAIN_SEND_BLOCKED } from '@/services/wifi/plain-send'
import { browserFamily } from '@/util/browser-family'

const M3Dialog = {
  inheritAttrs: false,
  render (this: any, h: any) {
    return h('div', { attrs: this.$attrs }, [this.$slots.default, this.$slots.actions])
  }
}
const make = (propsData: Record<string, unknown> = {}) => mount(PlainSendDialog, {
  propsData: { printer: 'Example printer', ways: [{ id: 'bluetooth', label: 'Use Bluetooth instead' }], ...propsData },
  stubs: { M3Dialog }
})

afterEach(() => { vi.useRealTimers() })

describe('PlainSendDialog', () => {
  it('orders Cancel, Send anyway, then the safer way, which the phone frame stacks on top', () => {
    expect(make().findAll('button').wrappers.map(b => b.text())).toEqual(['Cancel', 'Send anyway', 'Use Bluetooth instead'])
  })

  it('is described by the risk, with the unconfirmed line when it applies', () => {
    const wrapper = make({ unconfirmed: true })
    const described = wrapper.attributes('aria-describedby')!
    expect(wrapper.find(`#${described}`).text()).toContain('could read the Wi-Fi password.')
    expect(wrapper.find(`#${described}`).text()).toContain("Muon3D Print couldn't confirm this is Example printer.")
  })

  it('gives the focus back when it closes', () => {
    vi.useFakeTimers()
    const button = document.body.appendChild(document.createElement('button'))
    const wrapper = make({ returnTo: button })
    wrapper.destroy()
    vi.runAllTimers()
    expect(document.activeElement).toBe(button)
    button.remove()
  })

  it('names browsers that can send it, and not Bluetooth, when this one cannot', () => {
    expect(make({ blocked: true, ways: [] }).text()).toContain(PLAIN_SEND_BLOCKED)
    expect(PLAIN_SEND_BLOCKED).not.toContain('Bluetooth')
  })

  it('counts Chrome on an iPhone as Safari', () => {
    expect(browserFamily('Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1')).toBe('safari')
  })
})
