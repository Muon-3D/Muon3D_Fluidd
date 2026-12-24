import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import HeaderStop from '../HeaderStop.vue'
import FrameIcon from '@/components/ui/FrameIcon.vue'

const button = (nameOf: () => string, send: (name: string) => unknown = () => {}) => mount(HeaderStop, {
  propsData: { nameOf, aim: () => { const name = nameOf(); return () => send(name) } },
  mocks: { $route: { fullPath: '/hazel' } }
})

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
    const send = vi.fn()
    const w = button(() => '', send)
    expect(w.attributes('aria-label')).toBe('Emergency stop')
    await w.trigger('click')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('names the printer of the moment: after a switch, the next press is for the one then named', async () => {
    let name = 'Hazel'
    const send = vi.fn()
    const w = button(() => name, send)
    await w.trigger('click')
    name = 'Alder'
    await w.trigger('pointerenter')
    expect(w.attributes('aria-label')).toBe('Emergency stop Alder')
    await w.trigger('click')
    expect(send.mock.calls).toEqual([['Hazel'], ['Alder']])
  })

  it('a held Enter does not send again', () => {
    const w = button(() => 'Hazel')
    const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true })
    w.element.dispatchEvent(repeat)
    expect(repeat.defaultPrevented).toBe(true)
  })
})

describe('KAN-13215 one drawing of the stop', () => {
  it('a menu entry\'s icon is the same mark as the top bar\'s', () => {
    const paths = (w: ReturnType<typeof mount>) => w.findAll('path').wrappers.map(p => p.attributes('d'))
    const menu = mount(FrameIcon, { propsData: { name: 'estop', small: true } })
    expect(paths(menu)).toEqual(paths(button(() => 'Hazel')))
    expect(menu.classes()).toEqual(expect.arrayContaining(['stop-octagon', 'frame-icon', 'frame-icon--small']))
  })
})
