import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { setupPage, setupRoute } from '../setup-page'

function head () {
  const html = readFileSync('index.html', 'utf8')
  const start = html.indexOf('var path = location.hash')
  runInNewContext(html.slice(start, html.indexOf('try {', start)), { document, window, location: new URL('https://example.org/') })
}

it('keeps one tint until the last open setup closes, including across a theme change', async () => {
  const tint = document.createElement('meta')
  tint.name = 'theme-color'
  tint.content = '#f2f2f7'
  document.head.append(tint)
  const off = vi.fn()
  let change!: () => void
  const subscribe = vi.fn((receive: () => void) => {
    change = receive
    return off
  })
  vi.stubGlobal('muonTheme', { tint, subscribe })
  head()
  const shell = () => mount({
    directives: { setupPage },
    data: () => ({ open: true }),
    template: '<div v-setup-page="open" />'
  })
  const page = shell()
  const dialog = shell()
  try {
    expect(tint.content).toBe('#07090a')
    expect(document.documentElement.classList.contains('setup-open')).toBe(true)
    expect(subscribe).toHaveBeenCalledOnce()
    tint.content = '#141414'
    change()
    page.destroy()
    expect(tint.content).toBe('#07090a')
    await dialog.setData({ open: false })
    expect(tint.content).toBe('#141414')
    expect(document.documentElement.classList.contains('setup-open')).toBe(false)
    expect(off).toHaveBeenCalledOnce()
  } finally {
    page.destroy()
    dialog.destroy()
    delete window.muonSetupPaint
    tint.remove()
    vi.unstubAllGlobals()
  }
})

it('enters from the list, follows orientation and restores the light theme on any exit', () => {
  const tint = document.createElement('meta')
  tint.content = '#f2f2f7'
  const portrait = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', () => portrait)
  vi.stubGlobal('muonTheme', { tint, resolved: 'light', subscribe: () => vi.fn() })
  head()
  try {
    for (const route of ['setup', 'new-printer', 'setup-find']) {
      setupRoute(route)
      expect(tint.content).toBe('#f6f7f7')
      expect(document.documentElement.classList.contains('setup-open')).toBe(true)
      portrait.matches = false
      portrait.dispatchEvent(new Event('change'))
      expect(tint.content).toBe('#07090a')
      setupRoute('Printers')
      portrait.matches = true
      portrait.dispatchEvent(new Event('change'))
      expect(tint.content).toBe('#f2f2f7')
      expect(document.documentElement.classList.contains('setup-open')).toBe(false)
    }
  } finally {
    setupRoute()
    delete window.muonSetupPaint
    vi.unstubAllGlobals()
  }
})
