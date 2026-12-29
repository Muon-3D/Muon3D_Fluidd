import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { controlRoot } from '../control-root'
import { controlEntry } from '../../../../scripts/control-entry.mjs'

const oldWriter = vi.hoisted(() => vi.fn())
const mounted = vi.hoisted(() => vi.fn())
vi.mock('@/App.vue', async () => {
  const Vue = (await import('vue')).default
  return {
    default: Vue.extend({
      data () { return { dark: true, printing: false, progress: 42, slicer: false } },
      metaInfo () { return (this as any).slicer ? { link: [] } : { title: 'Boxwood · Overview', titleTemplate: 'Control · %s' } },
      computed: { pageIcon: () => ['legacy'], pageMeta: () => [{ name: 'theme-color', content: 'accent' }], title: () => 'Control', printInProgressIconDataUrl () { return (this as any).printing ? 'data:' : undefined } },
      watch: { dark: { immediate: true, handler: 'onThemeDark' } },
      mounted,
      methods: { onThemeDark: oldWriter },
      render (h) { return h('main', this.title) }
    })
  }
})

it('keeps the application root and all other metadata, leaving the icon to the head script', () => {
  const root = mount(controlRoot)
  expect(root.element.tagName).toBe('MAIN')
  expect(root.text()).toBe('Control')
  expect(mounted).toHaveBeenCalledOnce()
  expect(root.vm).toHaveProperty('pageIcon', [])
  root.destroy()
  expect(readFileSync('src/main.ts', 'utf8')).toContain('h(controlRoot)')
})

it('says the progress of a print first in the tab, as the icon used to show it, and nothing without one', async () => {
  const root = mount(controlRoot as any)
  const meta = () => (controlRoot as any).metaInfo.call(root.vm)
  expect(meta()).toEqual({ title: 'Boxwood · Overview', titleTemplate: 'Control · %s' })
  await root.setData({ printing: true })
  expect(meta()).toEqual({ title: 'Boxwood · Overview', titleTemplate: '42% · Control · %s' })
  // The slicer's page names its own tab.
  await root.setData({ slicer: true })
  expect(meta()).toEqual({ link: [] })
  root.destroy()
})

it('serves the same loading mark and offline icon without a legacy tab icon', () => {
  const html = controlEntry(readFileSync('index.html', 'utf8'))
  const doc = new DOMParser().parseFromString(html, 'text/html')
  expect(doc.querySelector('link[rel="icon"], link[rel="mask-icon"]')).toBeNull()
  expect(doc.querySelector('#muon-loader .mh-loading')).not.toBeNull()
  expect(doc.querySelector('head script')?.getAttribute('src')).toBe('/img/muon/v1/muon3d.theme.js')
})

it('restores the shared browser tint after the host clears startup metadata', () => {
  const tint = document.createElement('meta')
  tint.name = 'theme-color'
  tint.content = '#141414'
  document.head.append(tint)
  window.muonTheme = { tint, mode: 'dark', resolved: 'dark', chosen: false, set: vi.fn(), subscribe: () => () => {} }
  mounted.mockImplementationOnce(() => tint.remove())
  const root = mount(controlRoot)
  try {
    expect(tint.isConnected).toBe(true)
    expect(root.vm).toHaveProperty('pageMeta', [])
  } finally {
    root.destroy()
    tint.remove()
    delete window.muonTheme
  }
})

it('puts real startup progress inside the one shared loading mark', () => {
  const html = controlEntry(readFileSync('index.html', 'utf8'))
  const doc = new DOMParser().parseFromString(html, 'text/html')
  expect(doc.querySelectorAll('#muon-loader .muon-loader__bar')).toHaveLength(1)
  expect(doc.querySelector('#muon-loader .mh-loading > .mh-track > .muon-loader__fill')).not.toBeNull()
  expect(html).toContain('scaleX(var(--muon-loader-progress))')
  expect(html).not.toContain('muon-loader-sheen')
  const css = readFileSync('public/img/muon/v1/header.css', 'utf8')
  expect(css).toMatch(/\.mh-loading:empty::after,\.mh-track\s*\{[^}]*width:132px; height:3px/)
  expect(css).not.toContain('.mh-loading::after')
})

it('renders only the known visual parts, retaining the full startup alert, settings request and cached state', () => {
  const source = readFileSync('index.html', 'utf8')
  const output = controlEntry(source)
  const unchanged = (begin: string, end: string) => {
    const start = source.indexOf(begin)
    const finish = source.indexOf(end, start + begin.length)
    expect(start).toBeGreaterThan(0)
    expect(finish).toBeGreaterThan(start)
    expect(output).toContain(source.slice(start, finish))
  }
  unchanged('/* config.json is asked for', '</script>')
  unchanged('#muon-loader.muon-loader--cached', '</style>')
  unchanged('<div class="muon-loader__cached">', '</html>')
  expect(output).toContain('class="muon-stuck" role="alert"')
  expect(output).not.toMatch(/muon-loader__svg|muon-loader__span|localStorage.getItem\('muon3d\.theme'\)/)
  expect(output.match(/muon3d\.theme\.js/g)).toHaveLength(1)
  expect(() => controlEntry(source.replace('class="muon-loader__svg"', 'class="other"'))).toThrow(/visual/)
  expect(readFileSync('vite.config.ts', 'utf8')).toContain('controlEntry(html)')
})

it('keeps automatic mode through both the immediate and live root watchers', async () => {
  oldWriter.mockClear()
  const root = mount(controlRoot)
  try {
    expect(oldWriter).not.toHaveBeenCalled()
    await root.setData({ dark: false })
    expect(oldWriter).not.toHaveBeenCalled()
  } finally {
    root.destroy()
  }
})
