import { mount } from '@vue/test-utils'
import WifiEye from '../WifiEye.vue'
import { keyInput } from '../keyField'

const Field = {
  components: { WifiEye },
  data: () => ({ shown: false, text: 'wrongpass1' }),
  methods: { keyInput },
  template: '<div><input v-model="text" v-bind="keyInput(shown, \'Wi-Fi key\')"><input id="other"><wifi-eye v-model="shown" /></div>'
}

describe('WifiEye', () => {
  const open = () => {
    const wrapper = mount(Field as any, { attachTo: document.body, stubs: { 'v-icon': true } })
    const input = wrapper.find('input').element as HTMLInputElement
    // What the style was, and what the field said about itself, each time the browser was made to lay it out.
    const laidOut: string[] = []
    const rect = input.getBoundingClientRect()
    input.getBoundingClientRect = () => { laidOut.push(`${input.style.display} ${input.dataset.wifiKey}`); return rect }
    return { wrapper, input, laidOut }
  }

  // Safari goes on drawing the old picture of a focused field until the next key, unless the field is laid out again.
  it('has the focused field drawn again once it says shown, and once it says hidden', async () => {
    const { wrapper, input, laidOut } = open()
    input.focus()
    input.setSelectionRange(4, 4)
    await wrapper.find('button').trigger('click')
    await wrapper.vm.$nextTick()
    expect(laidOut).toEqual(['none shown'])
    await wrapper.find('button').trigger('click')
    await wrapper.vm.$nextTick()
    expect(laidOut).toEqual(['none shown', 'none hidden'])
    expect(input.style.display).toBe('')
    expect(input.value).toBe('wrongpass1')
    expect(input.selectionStart).toBe(4)
    expect(document.activeElement).toBe(input)
    wrapper.destroy()
  })

  it('leaves every other field alone', async () => {
    const { wrapper, laidOut } = open()
    const other = wrapper.find('#other').element as HTMLInputElement
    const read = vi.spyOn(other, 'getBoundingClientRect')
    other.focus()
    await wrapper.find('button').trigger('click')
    await wrapper.vm.$nextTick()
    expect(laidOut).toEqual([])
    expect(read).not.toHaveBeenCalled()
    wrapper.destroy()
  })
})
