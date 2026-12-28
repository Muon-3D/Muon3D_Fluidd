import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('accounts.html', () => {
  it('accounts.html has the body classes, first head script before styles, preload link and no inline script or style', () => {
    const html = readFileSync(join(process.cwd(), 'accounts.html'), 'utf8')
    const doc = new DOMParser().parseFromString(html, 'text/html')

    expect(doc.documentElement.getAttribute('lang')).toBe('en-GB')
    expect(doc.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(doc.documentElement.getAttribute('data-m3d-style')).toBe('glass')

    expect(doc.body.classList.contains('v-application')).toBe(true)
    expect(doc.body.classList.contains('theme--dark')).toBe(true)
    expect(doc.body.classList.contains('theme--light')).toBe(false)

    const firstAsset = doc.head.querySelector('script, link, style')
    expect(doc.querySelector('#app .mh-loading[role="status"]')).not.toBeNull()
    const firstBodyChild = doc.body.firstElementChild
    expect(firstBodyChild?.tagName).toBe('SCRIPT')
    expect(firstBodyChild?.getAttribute('src')).toBe('/accounts/theme-boot.js')
    expect(firstBodyChild?.hasAttribute('defer')).toBe(false)
    expect(firstBodyChild?.hasAttribute('async')).toBe(false)
    expect(Array.from(doc.querySelectorAll('script[src*="theme"]'))).toEqual([firstAsset, firstBodyChild])
    const adapter = readFileSync(join(process.cwd(), 'public/accounts/theme-boot.js'), 'utf8')
    expect(adapter).toContain('muonTheme')
    expect(adapter).not.toMatch(/localStorage|matchMedia|cookie|setItem|theme-color|dataset\.theme\s*=[^=]/)
    expect(firstAsset?.tagName).toBe('SCRIPT')
    expect(firstAsset?.getAttribute('src')).toBe('/img/muon/v1/muon3d.theme.js')
    expect(firstAsset?.hasAttribute('defer')).toBe(false)
    expect(firstAsset?.hasAttribute('async')).toBe(false)

    const scripts = Array.from(doc.querySelectorAll('script'))
    expect(scripts.length).toBeGreaterThan(0)
    for (const script of scripts) {
      expect(script.getAttribute('src')).toBeTruthy()
      expect(script.textContent?.trim()).toBe('')
    }

    expect(doc.querySelector('[style]')).toBeNull()
    expect(html).not.toMatch(/\sstyle\s*=/i)

    const preload = doc.head.querySelector(
      'link[rel="preload"][href="/fonts/krona-one-latin-400-normal.woff2"]'
    )
    expect(preload).not.toBeNull()
    expect(preload?.getAttribute('as')).toBe('font')
    expect(preload?.getAttribute('type')).toBe('font/woff2')
    expect(preload?.hasAttribute('crossorigin')).toBe(true)
  })
})
