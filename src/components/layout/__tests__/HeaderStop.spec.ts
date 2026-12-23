import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import HeaderStop from '../HeaderStop.vue'

const button = (nameOf: () => string) => mount(HeaderStop, { propsData: { nameOf }, mocks: { $route: { fullPath: '/hazel' } } })

describe('KAN-13215 the stop in the top bar', () => {
  it('is one button that names the printer, with the octagon and its white bar', () => {
    const w = button(() => 'Hazel')
    expect(w.element.tagName).toBe('BUTTON')
    expect(w.attributes('aria-label')).toBe('Emergency stop Hazel')
    expect(w.attributes('title')).toBe('Emergency stop Hazel')
    expect(w.attributes('disabled')).toBeUndefined()
    expect(w.findAll('path')).toHaveLength(2)
  })

  it('stops at one press, with nothing asked', async () => {
    const w = button(() => '')
    expect(w.attributes('aria-label')).toBe('Emergency stop')
    await w.trigger('click')
    expect(w.emitted('stop')).toHaveLength(1)
  })

  it('names the printer of the moment: after a switch, the next press is for the one then named', async () => {
    let name = 'Hazel'
    const w = button(() => name)
    await w.trigger('click')
    name = 'Alder'
    await w.trigger('pointerenter')
    expect(w.attributes('aria-label')).toBe('Emergency stop Alder')
    await w.trigger('click')
    expect(w.emitted('stop')).toHaveLength(2)
  })

  it('a held Enter does not send again', () => {
    const w = button(() => 'Hazel')
    const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true })
    w.element.dispatchEvent(repeat)
    expect(repeat.defaultPrevented).toBe(true)
  })
})
