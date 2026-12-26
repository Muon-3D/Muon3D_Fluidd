import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import BrowserMixin from '../browser'

function host (mobile: boolean, userAgentData?: { mobile: boolean }) {
  const Probe = Vue.extend({ mixins: [BrowserMixin as never], render: h => h('i') })
  if (userAgentData) Object.defineProperty(navigator, 'userAgentData', { value: userAgentData, configurable: true })
  else delete (navigator as any).userAgentData
  const original = navigator.userAgent
  Object.defineProperty(navigator, 'userAgent', { value: original, configurable: true })
  return shallowMount(Probe, { mocks: { $vuetify: { breakpoint: { mobile } } } }).vm as never as Record<string, any>
}

afterEach(() => { delete (navigator as any).userAgentData })

describe('BrowserMixin', () => {
  it('reads the mobile viewport answer from Vuetify', () => {
    expect(host(true).isMobileViewport).toBe(true)
    expect(host(false).isMobileViewport).toBe(false)
  })

  it('believes userAgentData.mobile when the browser reports it', () => {
    expect(host(false, { mobile: true }).isMobileUserAgent).toBe(true)
    expect(host(false, { mobile: false }).isMobileUserAgent).toBe(false)
  })

  it('falls back to the user agent string without userAgentData', () => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', configurable: true })
    expect(host(false).isMobileUserAgent).toBe(true)
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/121.0', configurable: true })
    expect(host(false).isMobileUserAgent).toBe(false)
  })
})
