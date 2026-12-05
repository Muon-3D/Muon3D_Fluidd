import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import { useAuthHandoff } from '@/accounts/components/AuthScreens.vue'

const Harness = defineComponent({
  setup () {
    const page = ref<HTMLElement>()
    return { page, handoff: useAuthHandoff(page) }
  },
  render (h) {
    return h('main', { ref: 'page' })
  }
})

function opacityEvent (type: 'transitionend' | 'transitioncancel') {
  return Object.assign(new Event(type), { propertyName: 'opacity', pseudoElement: '' })
}

describe('Accounts handoff', () => {
  let layout: ReturnType<typeof mount<typeof Harness>>
  const assign = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    assign.mockClear()
    layout = mount(Harness)

    const browser = window
    vi.stubGlobal('window', {
      location: { assign },
      getComputedStyle: browser.getComputedStyle.bind(browser),
      addEventListener: browser.addEventListener.bind(browser),
      removeEventListener: browser.removeEventListener.bind(browser),
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout
    })
  })

  afterEach(() => {
    layout.destroy()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function startFade () {
    class OpacityTransition {
      transitionProperty = 'opacity'
      effect = { getComputedTiming: () => ({ duration: 240, endTime: 1140 }) }
    }
    vi.stubGlobal('CSSTransition', OpacityTransition)
    Object.defineProperty(layout.element, 'getAnimations', {
      value: () => [new OpacityTransition()]
    })
    layout.vm.handoff('#handoff')
  }

  it('keeps the first destination when activated twice during the fade', () => {
    startFade()
    layout.vm.handoff('#second')

    vi.advanceTimersByTime(1000)
    expect(assign).not.toHaveBeenCalled()
    layout.element.dispatchEvent(opacityEvent('transitionend'))
    vi.runAllTimers()
    layout.vm.handoff('#second')

    expect(assign.mock.calls).toEqual([['#handoff']])
  })

  it('removes the pending fade listeners and timer when the layout unmounts', () => {
    startFade()
    const page = layout.element
    const onRemove = vi.spyOn(page, 'removeEventListener')
    layout.destroy()

    expect(onRemove).toHaveBeenCalledWith('transitionend', expect.any(Function))
    expect(onRemove).toHaveBeenCalledWith('transitioncancel', expect.any(Function))
    expect(vi.getTimerCount()).toBe(0)
    page.dispatchEvent(opacityEvent('transitionend'))
    vi.runAllTimers()
    expect(assign).not.toHaveBeenCalled()
  })

  it('keeps fading through the initial pageshow and resets on a bfcache restore', () => {
    startFade()
    globalThis.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }))
    expect(layout.classes()).toContain('auth-page--leaving')
    expect(assign).not.toHaveBeenCalled()
    layout.element.dispatchEvent(opacityEvent('transitionend'))
    expect(assign.mock.calls).toEqual([['#handoff']])

    globalThis.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    expect(layout.classes()).not.toContain('auth-page--leaving')
  })

  it('continues the handoff when the opacity transition is cancelled', () => {
    startFade()
    layout.element.dispatchEvent(opacityEvent('transitioncancel'))
    vi.runAllTimers()

    expect(assign.mock.calls).toEqual([['#handoff']])
  })
})
