import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ProductSwitcher from '../ProductSwitcher.vue'
import SuiteSelector from '../SuiteSelector.vue'

vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null } }))
vi.mock('@/services/control/leaving-loses', () => ({ leavingLoses: () => '' }))

const destroy: Array<() => void> = []
afterEach(() => {
  for (const close of destroy.splice(0)) close()
  vi.useRealTimers()
})

function loading () {
  vi.useFakeTimers()
  let deliver!: (component: typeof SuiteSelector) => void
  const file = new Promise<typeof SuiteSelector>(resolve => { deliver = resolve })
  const bar = mount(ProductSwitcher, {
    attachTo: document.body,
    mocks: { $route: { path: '/', fullPath: '/' } },
    components: { LoadedSelector: () => file }
  })
  const other = document.body.appendChild(document.createElement('button'))
  destroy.push(() => other.remove())
  destroy.push(() => bar.destroy())
  const early = bar.get('[data-tid=suite-selector-loading]')
  const ready = async () => {
    deliver(SuiteSelector)
    await file
    await Vue.nextTick()
    await Vue.nextTick()
    expect(bar.find('[data-tid=suite-selector-loading]').exists()).toBe(false)
    return bar.get('[data-tid=suite-selector]')
  }
  return { bar, early, ready, other }
}

describe('the product button while its file is loading', () => {
  it('takes one early request, opens once, and hands focus back on Escape', async () => {
    const { bar, early, ready } = loading()
    expect(early.attributes('aria-label')).toBe('Muon3D Control: switch product')
    expect(early.text().replace(/\s+/g, ' ')).toBe('MUON3D Control')
    await early.trigger('click')
    await early.trigger('click')
    vi.advanceTimersByTime(2999)
    const button = await ready()
    expect(bar.findAll('[role=menu]')).toHaveLength(1)
    expect(document.activeElement).toBe(bar.get('[data-tid=suite-item-control]').element)
    await bar.get('[role=menu]').trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(button.element)
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it('does not take focus after a keyboard shortcut or consume its event', async () => {
    const { early, ready } = loading()
    await early.trigger('click')
    const heard = vi.fn()
    window.addEventListener('keydown', heard, { once: true })
    const key = new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })
    expect(document.body.dispatchEvent(key)).toBe(true)
    expect(heard).toHaveBeenCalledOnce()
    const button = await ready()
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it('remembers the primary press if the button is replaced before pointerup', async () => {
    const { early, ready } = loading()
    await early.trigger('pointerdown', { button: 0 })
    const button = await ready()
    expect(button.attributes('aria-expanded')).toBe('true')
  })

  it('ignores a secondary press and a cancelled gesture', async () => {
    const { early, ready } = loading()
    await early.trigger('pointerdown', { button: 0 })
    await early.trigger('pointercancel')
    await early.trigger('pointerdown', { button: 2 })
    const button = await ready()
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it.each(['Enter', ' ', 'ArrowDown', 'ArrowUp'])('handles %j on keydown even when the file arrives before keyup', async key => {
    const { bar, early, ready } = loading()
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    early.element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    await ready()
    const item = key === 'ArrowUp' ? 'store' : 'control'
    expect(document.activeElement).toBe(bar.get(`[data-tid=suite-item-${item}]`).element)
  })

  it('keeps keyboard focus without opening on Tab to the trigger', async () => {
    const { early, ready } = loading()
    ;(early.element as HTMLElement).focus()
    const button = await ready()
    expect(document.activeElement).toBe(button.element)
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it.each(['pointerdown', 'click', 'Escape', 'focus', 'blur', 'timeout', 'late timer'])('forgets the press after %s and still works on the next click', async reason => {
    const { other, early, ready } = loading()
    await early.trigger('click')
    if (reason === 'timeout') vi.advanceTimersByTime(3000)
    else if (reason === 'late timer') vi.setSystemTime(Date.now() + 3001)
    else if (reason === 'focus') other.focus()
    else if (reason === 'blur') window.dispatchEvent(new Event('blur'))
    else {
      const event = reason === 'Escape'
        ? new KeyboardEvent('keydown', { key: reason, bubbles: true, cancelable: true })
        : new MouseEvent(reason, { bubbles: true, cancelable: true })
      const heard = vi.fn()
      other.addEventListener(event.type, heard)
      expect(other.dispatchEvent(event)).toBe(true)
      expect(heard).toHaveBeenCalledOnce()
    }
    const button = await ready()
    expect(button.attributes('aria-expanded')).toBe('false')
    if (reason === 'focus') expect(document.activeElement).toBe(other)
    await button.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('true')
  })
})
