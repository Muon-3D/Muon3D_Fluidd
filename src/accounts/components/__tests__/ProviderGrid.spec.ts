import { mount } from '@vue/test-utils'
import type { ComponentOptions } from 'vue'
import type Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ProviderGrid from '../ProviderGrid.vue'
import type { Provider } from '../../services/providers'

const providers: Provider[] = [
  { id: 'google', enabled: true },
  { id: 'github', enabled: true, last_used: true },
  { id: 'microsoft', enabled: false },
  { id: 'apple', enabled: true }
]

function mountGrid (list?: Provider[]) {
  return mount(ProviderGrid as unknown as ComponentOptions<Vue>, {
    propsData: { intent: 'signin', providers: list }
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'fonts')
})

describe('ProviderGrid', () => {
  it('last used moves first with badge', () => {
    const grid = mountGrid(providers)
    const buttons = grid.findAll('button, [role="button"]')
    expect(buttons.at(0).attributes('aria-label')).toBe('Continue with GitHub')
    expect(buttons.at(0).text()).toContain('Last used')
    expect(buttons.at(1).attributes('aria-label')).toBe('Continue with Google')
    grid.destroy()
  })

  it('disabled are not focusable and say Soon', () => {
    const grid = mountGrid(providers)
    const microsoft = grid.get('[role="button"][aria-label="Continue with Microsoft"]')
    expect(microsoft.element.tagName).toBe('SPAN')
    expect(microsoft.attributes('aria-disabled')).toBe('true')
    expect(microsoft.attributes('tabindex')).toBeUndefined()
    expect(microsoft.text()).toContain('Soon')
    grid.destroy()
  })

  it('placeholders before data have no Soon', () => {
    const grid = mountGrid()
    expect(grid.findAll('[role="button"][aria-disabled="true"]')).toHaveLength(4)
    expect(grid.text()).not.toContain('Soon')
    grid.destroy()
  })

  it('renders the provider name and full label on enabled buttons', () => {
    const grid = mountGrid(providers)
    const google = grid.get('button[aria-label="Continue with Google"]')
    expect(google.get('.pg-label').text()).toBe('Continue with Google')
    expect(google.get('.provider-control__prefix').text()).toBe('Continue with')
    grid.destroy()
  })

  it('restores provider activation only after a persisted pageshow', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    const grid = mountGrid(providers)
    const github = grid.get('button[aria-label="Continue with GitHub"]')
    const google = grid.get('button[aria-label="Continue with Google"]')
    const apple = grid.get('button[aria-label="Continue with Apple"]')
    const microsoft = grid.get('[role="button"][aria-label="Continue with Microsoft"]')

    try {
      await github.trigger('click')
      expect(github.attributes('aria-busy')).toBe('true')
      expect(github.attributes('disabled')).toBeUndefined()
      expect(google.attributes('disabled')).toBeDefined()
      expect(apple.attributes('disabled')).toBeDefined()
      expect(assign).toHaveBeenCalledWith('/oauth/github/start?intent=signin')

      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }))
      await google.trigger('click')
      expect(github.attributes('aria-busy')).toBe('true')
      expect(google.attributes('disabled')).toBeDefined()
      expect(assign).toHaveBeenCalledTimes(1)

      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      await grid.vm.$nextTick()
      for (const button of [github, google, apple]) {
        expect(button.attributes('disabled')).toBeUndefined()
        expect(button.attributes('aria-busy')).toBeUndefined()
      }
      expect(microsoft.attributes('aria-disabled')).toBe('true')
      expect(microsoft.attributes('tabindex')).toBeUndefined()
      expect(microsoft.text()).toContain('Soon')
      await google.trigger('click')
      expect(assign).toHaveBeenCalledTimes(2)
      expect(assign).toHaveBeenLastCalledWith('/oauth/google/start?intent=signin')
    } finally {
      grid.destroy()
    }
  })

  it('removes the registered pageshow listener on unmount', () => {
    const browserWindow: Window = window
    const addListener = vi.spyOn(browserWindow, 'addEventListener')
    const removeListener = vi.spyOn(browserWindow, 'removeEventListener')
    const grid = mountGrid(providers)
    const registrations = addListener.mock.calls.filter(([type]) => type === 'pageshow')
    const removalsBeforeUnmount = removeListener.mock.calls.length

    grid.destroy()

    expect(registrations).toHaveLength(1)
    const removals = removeListener.mock.calls.slice(removalsBeforeUnmount)
      .filter(([type]) => type === 'pageshow')
    expect(removals).toEqual(registrations)
  })

  it('names-only guard when a label overflows', async () => {
    let resize!: ResizeObserverCallback
    let fontsReady!: () => void
    vi.stubGlobal('ResizeObserver', class {
      constructor (callback: ResizeObserverCallback) { resize = callback }
      observe () {}
      disconnect () {}
    })
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: new Promise<void>(resolve => { fontsReady = resolve }) }
    })
    const grid = mountGrid(providers)
    const labels = grid.findAll('.pg-label')
    const github = labels.wrappers.find(label => label.text().includes('GitHub'))!
    Object.defineProperty(github.element, 'scrollWidth', { configurable: true, value: 125 })
    Object.defineProperty(github.element, 'clientWidth', { configurable: true, value: 100 })
    expect(grid.classes()).not.toContain('names-only')
    fontsReady()
    await Promise.resolve()
    await grid.vm.$nextTick()
    expect(grid.classes()).toContain('names-only')
    Object.defineProperty(github.element, 'clientWidth', { value: 150 })
    resize([], {} as ResizeObserver)
    await grid.vm.$nextTick()
    expect(grid.classes()).not.toContain('names-only')
    grid.destroy()
  })
})
