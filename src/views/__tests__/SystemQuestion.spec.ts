import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parse } from 'postcss'
import { mount } from '@vue/test-utils'
import Vue from 'vue'
import SystemQuestion from '../SystemQuestion.vue'
import { closeBeforeQuestion } from '@/components/layout/question'

// Apply the compiled rules to the mounted question. Playwright checks the resulting dimensions.
const sass = createRequire(import.meta.url)('sass')
const styles = ['SystemQuestion', 'System'].map(name => {
  const file = readFileSync(`src/views/${name}.vue`, 'utf8')
  return file.split('<style').slice(1).map(part => part.slice(part.indexOf('>') + 1, part.indexOf('</style>'))).join('\n')
}).join('\n')
const css = sass.renderSync({ data: styles }).css.toString()
const el = (selector: string) => document.querySelector<HTMLElement>(selector)!
const click = (target: HTMLElement) => target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
const panel = () => el('[role=alertdialog]')
const cancel = vi.fn()
let destroy: () => void

function show (sheet = true) {
  const view = mount(SystemQuestion, {
    attachTo: el('#mount'),
    propsData: { sheet, tall: false },
    slots: { default: '<div class="sys__ask-acts"><button class="cbtn">Keep printing</button></div>' },
    listeners: { cancel }
  })
  destroy = () => view.destroy()
  return view
}

beforeEach(() => {
  vi.useFakeTimers()
  cancel.mockReset()
  vi.spyOn(history, 'back').mockImplementation(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  document.body.innerHTML = `
    <div class="v-application"><div class="v-application--wrap">
      <header class="app-header"><button class="header-stop">Stop</button></header>
      <main><button id="power"></button><div id="mount"></div></main>
      <nav class="app-tab-bar__tabs"></nav>
      <div class="stop-notice"></div>
    </div><div inert id="previous"></div></div>`
  vi.spyOn(el('.app-header'), 'getBoundingClientRect').mockReturnValue({ bottom: 56 } as DOMRect)
  vi.spyOn(el('nav'), 'getBoundingClientRect').mockReturnValue({ top: 401, height: 79 } as DOMRect)
})

afterEach(() => {
  destroy()
  vi.advanceTimersByTime(500)
  history.replaceState(null, '')
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the System question', () => {
  it.each([false, true])('scrolls as a whole, with wrapping answers in reach (landscape %s)', sideways => {
    const rules = parse(css)
    rules.walkAtRules('media', rule => {
      if (sideways && rule.params.includes('orientation: landscape')) rule.replaceWith(...rule.nodes!)
    })
    const style = document.createElement('style')
    style.textContent = rules.toString()
    document.head.appendChild(style)
    try {
      show()
      const get = (selector: string) => getComputedStyle(el(selector))
      expect(get('html').overflow).toBe('hidden')
      expect(get('.sys__ask').overflowY).toBe('auto')
      expect(get('.sys__ask-acts').flexDirection).toBe(sideways ? 'row' : 'column')
      expect(get('.sys__ask-acts').position).toBe('static')
      expect(get('.cbtn').whiteSpace).toBe('normal')
      expect(parseInt(get('.cbtn').minHeight)).toBeGreaterThanOrEqual(44)
      expect(get('.cbtn').height).toBe('auto')
    } finally {
      style.remove()
    }
  })

  it('closes open controls before the sheet, leaves the header and notice, and restores the page', async () => {
    const close = vi.fn(() => expect(el('.system-sheet')).toBeNull())
    const off = closeBeforeQuestion(close)
    show()
    off()
    expect(close).toHaveBeenCalledOnce()
    expect(panel().closest('[inert]')).toBeNull()
    expect(el('.header-stop').closest('[inert]')).toBeNull()
    expect(el('.stop-notice').closest('[inert]')).toBeNull()
    expect(el('main').hasAttribute('inert')).toBe(true)
    expect(el('nav').hasAttribute('inert')).toBe(true)
    expect(document.documentElement.classList.contains('system-asking')).toBe(true)
    const toast = document.body.appendChild(document.createElement('button'))
    await Vue.nextTick()
    expect(toast.hasAttribute('inert')).toBe(true)
    // What Vue does to a part that binds the attribute itself, at every redraw.
    for (let n = 0; n < 3; n++) {
      el('nav').removeAttribute('inert')
      await Vue.nextTick()
      expect(el('nav').hasAttribute('inert')).toBe(true)
    }
    destroy()
    expect(document.documentElement.classList.contains('system-asking')).toBe(false)
    expect(el('main').hasAttribute('inert')).toBe(false)
    expect(el('nav').hasAttribute('inert')).toBe(false)
    expect(toast.hasAttribute('inert')).toBe(false)
    expect(el('#previous').hasAttribute('inert')).toBe(true)
    expect(panel()).toBeNull()
  })

  it('keeps taps off the page for 400 ms after removal, including when the question is called off', () => {
    show()
    destroy()
    vi.advanceTimersByTime(399)
    expect(click(el('#power'))).toBe(false)
    expect(click(el('.header-stop'))).toBe(true)
    vi.advanceTimersByTime(1)
    expect(click(el('#power'))).toBe(true)
    expect(history.back).toHaveBeenCalledOnce()
  })

  it('takes the scrim and a downward pull, but not an upward or cancelled pull', () => {
    show()
    const grip = el('.system-grip')
    const drag = (type: string, clientY: number) => grip.dispatchEvent(Object.assign(new MouseEvent(type, { clientY }), { pointerId: 4 }))
    drag('pointerdown', 80)
    drag('pointerup', 20)
    drag('pointerdown', 80)
    drag('pointercancel', 110)
    drag('pointerup', 160)
    expect(cancel).not.toHaveBeenCalled()
    drag('pointerdown', 80)
    drag('pointerup', 140)
    expect(cancel).toHaveBeenCalledOnce()
    click(el('.system-scrim'))
    expect(cancel).toHaveBeenCalledTimes(2)
  })

  it('consumes one Back without taking another history step', () => {
    history.replaceState({ key: 'system' }, '')
    show()
    expect(history.state.key).toBe('system')
    window.dispatchEvent(new PopStateEvent('popstate', { state: { key: 'system' } }))
    expect(cancel).toHaveBeenCalledOnce()
    destroy()
    expect(history.back).not.toHaveBeenCalled()
  })

  it('waits for the previous history step when another question follows at once', async () => {
    vi.mocked(history.back).mockImplementationOnce(() => {})
    const push = vi.spyOn(history, 'pushState')
    const view = show()
    await view.setProps({ sheet: false })
    await view.setProps({ sheet: true })
    expect(push).toHaveBeenCalledOnce()
    window.dispatchEvent(new PopStateEvent('popstate'))
    await Vue.nextTick()
    expect(cancel).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('reserves the visible notice and keeps shortcuts from the page', () => {
    vi.spyOn(el('.stop-notice'), 'getBoundingClientRect').mockReturnValue({ bottom: 104 } as DOMRect)
    const shortcut = vi.fn()
    window.addEventListener('keydown', shortcut)
    try {
      show()
      expect(el('.system-sheet').style.top).toBe('104px')
      panel().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'k' }))
      expect(shortcut).not.toHaveBeenCalled()
      destroy()
      el('#power').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'k' }))
      expect(shortcut).toHaveBeenCalledOnce()
    } finally {
      window.removeEventListener('keydown', shortcut)
    }
  })

  it('measures the actual tab edge, zoom and keyboard without resizing the page', () => {
    const view = Object.assign(new EventTarget(), { offsetLeft: 0, offsetTop: 0, width: 320, height: 480 })
    vi.stubGlobal('visualViewport', view)
    show()
    const sheet = el('.system-sheet')
    expect(sheet.style.top).toBe('56px')
    expect(sheet.style.height).toBe('345px')
    Object.assign(view, { offsetLeft: 54, offsetTop: 90, width: 160, height: 180 })
    view.dispatchEvent(new Event('scroll'))
    expect(sheet.style.left).toBe('54px')
    expect(sheet.style.width).toBe('160px')
    expect(sheet.style.top).toBe('90px')
    expect(sheet.style.height).toBe('180px')
    view.height = 240
    view.dispatchEvent(new Event('resize'))
    expect(sheet.style.height).toBe('240px')
  })

  it('moves the same question in and out of the card, leaving wide pages alone', async () => {
    const view = show(false)
    const ask = panel()
    expect(el('main').contains(ask)).toBe(true)
    expect(click(el('#power'))).toBe(true)
    await view.setProps({ sheet: true })
    expect(el('main').contains(ask)).toBe(false)
    expect(panel()).toBe(ask)
    await view.setProps({ sheet: false })
    expect(el('main').contains(ask)).toBe(true)
    expect(el('main').hasAttribute('inert')).toBe(false)
    expect(cancel).not.toHaveBeenCalled()
  })
})
