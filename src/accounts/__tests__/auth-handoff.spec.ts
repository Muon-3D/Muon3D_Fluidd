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
    return h('main', { ref: 'page' }, [
      h('button', { on: { click: () => this.handoff('#handoff') } }),
      h('button', { on: { click: () => this.handoff('#second') } })
    ])
  }
})

const mountLayout = () => mount(Harness)

function opacityEvent (type: 'transitionend' | 'transitioncancel') {
  return Object.assign(new Event(type), { propertyName: 'opacity', pseudoElement: '' })
}

describe('Accounts handoff', () => {
  let layout: ReturnType<typeof mountLayout>
  const assign = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    assign.mockClear()
    layout = mountLayout()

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

  function activate (index: number) {
    const button = layout.findAll('button').at(index).element as HTMLButtonElement
    button.click()
  }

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
    activate(0)
  }

  it('keeps the first destination when activated twice during the fade', () => {
    startFade()
    activate(1)

    vi.advanceTimersByTime(1000)
    expect(assign).not.toHaveBeenCalled()
    layout.element.dispatchEvent(opacityEvent('transitionend'))
    vi.runAllTimers()
    activate(1)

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

    expect(assign.mock.calls).toEqual([['#handoff']])
    vi.runAllTimers()
    expect(assign.mock.calls).toEqual([['#handoff']])
  })

  it('discards the pending handoff on same-document Back and accepts a new one', () => {
    startFade()
    globalThis.dispatchEvent(new PopStateEvent('popstate'))

    expect(layout.classes()).not.toContain('auth-page--leaving')
    expect(vi.getTimerCount()).toBe(0)
    layout.element.dispatchEvent(opacityEvent('transitioncancel'))
    expect(assign).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(assign).not.toHaveBeenCalled()

    activate(1)
    layout.element.dispatchEvent(opacityEvent('transitionend'))
    expect(assign.mock.calls).toEqual([['#second']])
  })
})
