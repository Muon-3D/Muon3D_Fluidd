import { mount } from '@vue/test-utils'
import type { ComponentOptions } from 'vue'
import type Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ProviderGrid from '../ProviderGrid.vue'
import gridSource from '../ProviderGrid.vue?raw'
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

  it('label rule by width at 232 px', () => {
    // jsdom cannot evaluate container queries. The host specs exercise the rendered breakpoints.
    expect(gridSource).toMatch(/@container[^\n]*\b232px\b/)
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
