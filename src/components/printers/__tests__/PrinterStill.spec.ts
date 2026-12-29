import Vue from 'vue'
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PrinterStill from '../PrinterStill.vue'

function makeStore (isDark: boolean) {
  return {
    state: Vue.observable({
      config: {
        uiSettings: {
          theme: {
            isDark
          }
        }
      }
    })
  }
}

describe('PrinterStill', () => {
  it('one image per theme', async () => {
    const $store = makeStore(true)
    const wrapper = mount(PrinterStill, {
      mocks: { $store }
    })

    const darkImgs = wrapper.findAll('img')
    expect(darkImgs.length).toBe(1)
    expect(darkImgs.at(0).attributes('src')).toContain('-dark')
    expect(darkImgs.at(0).attributes('src')).not.toContain('-light')

    $store.state.config.uiSettings.theme.isDark = false
    await wrapper.vm.$nextTick()

    const lightImgs = wrapper.findAll('img')
    expect(lightImgs.length).toBe(1)
    expect(lightImgs.at(0).attributes('src')).toContain('-light')
    expect(lightImgs.at(0).attributes('src')).not.toContain('-dark')
  })

  it('sets the intrinsic dimensions and image loading attributes', () => {
    const wrapper = mount(PrinterStill, {
      mocks: { $store: makeStore(true) }
    })

    const img = wrapper.find('img')
    expect(img.attributes('width')).toBe('1000')
    expect(img.attributes('height')).toBe('800')
    expect(img.attributes('decoding')).toBe('async')
    expect(img.attributes('loading')).toBe('lazy')
    expect(img.attributes('alt')).toBe('')

    const eagerWrapper = mount(PrinterStill, {
      propsData: { eager: true },
      mocks: { $store: makeStore(true) }
    })
    expect(eagerWrapper.find('img').attributes('loading')).toBe('eager')
  })

  it('in a row, where the dark picture can’t be made out: the near one, without a background', () => {
    for (const dark of [true, false]) {
      const img = mount(PrinterStill, { propsData: { size: 'row' }, mocks: { $store: makeStore(dark) } }).find('img')
      expect(img.attributes('src')).toContain('m1-thumb')
      expect(img.attributes('width')).toBe(img.attributes('height'))
    }
  })

  it('cut size is 140 by 112', () => {
    const wrapper = mount(PrinterStill, {
      propsData: { size: 'cut' },
      mocks: { $store: makeStore(true) }
    })

    expect(wrapper.classes()).toContain('printer-still--cut')
    const el = wrapper.element as HTMLElement
    expect(el.style.width).toBe('140px')
    expect(el.style.height).toBe('112px')
  })

  it('never shows a leftover print on an offline card in either theme', async () => {
    for (const dark of [true, false]) {
      const wrapper = mount(PrinterStill, { propsData: { printing: true }, mocks: { $store: makeStore(dark) } })
      const theme = dark ? 'dark' : 'light'
      expect(wrapper.get('img').attributes('src')).toContain('m1-card-' + theme)
      await wrapper.setProps({ offline: true })
      expect(wrapper.get('img').attributes('src')).toContain('m1-card-empty-' + theme)
      wrapper.destroy()
    }
  })

  it('offline dims to 0.35', () => {
    const wrapper = mount(PrinterStill, {
      propsData: { offline: true },
      mocks: { $store: makeStore(true) }
    })

    expect(wrapper.classes()).toContain('printer-still--offline')
    expect((wrapper.element as HTMLElement).style.opacity).toBe('0.35')
  })
})
