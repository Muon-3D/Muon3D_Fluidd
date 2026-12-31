import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SetupMoving from '../SetupMoving.vue'
import en from '@/locales/en.yaml'

const t = (key: string): string => String(key.split('.').reduce((node: any, part) => node?.[part], en) ?? key)
const POWER = "use the stop on the printer's screen if it shows one, or switch it off at the power."

const show = (props: Record<string, boolean>, keyboard: boolean) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: keyboard && query === '(hover: hover) and (pointer: fine)' }))
  return mount(SetupMoving, { propsData: props, mocks: { $t: t } })
}
const words = (wrapper: ReturnType<typeof show>) => wrapper.find('p').text().replace(/\s+/g, ' ')

afterEach(() => { vi.unstubAllGlobals() })

describe('the line while the printer in set-up may move', () => {
  it('where there is a page to open: points to it, with the button', () => {
    const wrapper = show({ canOpen: true, keyOpen: true }, true)
    expect(words(wrapper)).toBe('The printer may move and heat up now. To stop it, open the printer page.')
    expect(wrapper.find('[data-tid="setup-moving-open"]').exists()).toBe(true)
  })

  it('over Bluetooth, with a page and a keyboard: names the key as well', () => {
    const wrapper = show({ canOpen: true, keyOpen: true, keyToo: true }, true)
    expect(words(wrapper)).toBe('The printer may move and heat up now. To stop it, open the printer page, or press Ctrl+Shift+E, or switch it off at the power.')
    expect(words(show({ canOpen: true, keyOpen: true, keyToo: true }, false))).toBe('The printer may move and heat up now. To stop it, open the printer page, or switch it off at the power.')
  })

  it('without a page, with a keyboard: names the key, the screen and the power', () => {
    const wrapper = show({ keyOpen: true }, true)
    expect(words(wrapper)).toBe(`The printer may move and heat up now. To stop it, press Ctrl+Shift+E, or ${POWER}`)
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it.each([
    ['on a phone', true, false],
    ['with a keyboard where the key has no way', false, true]
  ])('%s: no key is named', (_, keyOpen, keyboard) => {
    const wrapper = show({ keyOpen }, keyboard)
    expect(words(wrapper)).toBe(`The printer may move and heat up now. To stop it, ${POWER}`)
    expect(wrapper.find('button').exists()).toBe(false)
  })
})
