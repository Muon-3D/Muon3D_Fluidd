/** Check the artwork as decoded, including maskable safe areas and a live theme change. */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'

test.beforeEach(async ({ page }) => {
  await page.goto('/settings/appearance')
  await ready(page)
  const scheme = await page.locator('html').getAttribute('data-theme')
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', scheme === 'light' ? '#f2f2f7' : '#141414')
})

async function look (page: Page, href: string, light = false) {
  return page.evaluate(async ({ href, light }) => {
    const image = new Image()
    image.src = href
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const near = (i: number, c: number[]) => Math.abs(data[i] - c[0]) < 24 && Math.abs(data[i + 1] - c[1]) < 24 && Math.abs(data[i + 2] - c[2]) < 24 && data[i + 3] > 200
    const teal = light ? [0x1e, 0x7f, 0x79] : [0x80, 0xd6, 0xd1]
    const ground = light ? [255, 255, 255] : [0x10, 0x17, 0x19]
    let ink = 0
    let radius = 0
    for (let i = 0; i < data.length; i += 4) {
      if (!near(i, teal)) continue
      ink++
      const x = (i / 4 % canvas.width + 0.5) / canvas.width - 0.5
      const y = (Math.floor(i / 4 / canvas.width) + 0.5) / canvas.height - 0.5
      radius = Math.max(radius, Math.hypot(x, y))
    }
    return { width: canvas.width, height: canvas.height, ink, radius, ground: near(0, ground) }
  }, { href, light })
}

test('a single tab icon follows the theme without a reload or a competing printer icon', async ({ page }) => {
  const icon = page.locator('link[rel~="icon"]')
  for (const mode of ['dark', 'light', 'dark'] as const) {
    await page.evaluate(value => window.muonTheme!.set(value), mode)
    await expect(icon).toHaveCount(1)
    await expect(icon).toHaveAttribute('type', 'image/svg+xml')
    await expect(icon).toHaveAttribute('sizes', 'any')
    await expect(icon).toHaveAttribute('href', new RegExp('/img/muon/v1/' + mode + '\\.svg$'))
    const seen = await look(page, (await icon.getAttribute('href'))!, mode === 'light')
    expect(seen).toMatchObject({ width: 1024, height: 1024, ground: true })
    expect(seen.ink).toBeGreaterThan(1000)
    expect(seen.radius).toBeGreaterThan(.4)
  }
  const touch = page.locator('link[rel="apple-touch-icon"]')
  await expect(touch).toHaveCount(1)
  const home = await look(page, (await touch.getAttribute('href'))!)
  expect(home).toMatchObject({ width: 180, height: 180, ground: true })
  expect(home.ink).toBeGreaterThan(100)
})

test('the install manifest lists the wordmark, plain and maskable, in both resolutions', async ({ page }) => {
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(href).toBeTruthy()
  const manifest = await (await page.request.get(new URL(href!, page.url()).href)).json()
  const icons: Array<{ src: string, sizes: string, purpose?: string }> = manifest.icons
  expect(icons.map(i => (i.purpose ?? 'any') + i.sizes).sort()).toEqual(['any192x192', 'any512x512', 'maskable192x192', 'maskable512x512'])
  for (const icon of icons) {
    const seen = await look(page, new URL(icon.src, new URL(href!, page.url())).href)
    expect(seen.width + 'x' + seen.height, icon.src).toBe(icon.sizes)
    expect(seen.ink).toBeGreaterThan(100)
    expect(seen.ground).toBe(true)
    if (icon.purpose === 'maskable') expect(seen.radius).toBeLessThan(.4)
  }
})

test('both tab variants use the same approved wordmark path', async ({ page }) => {
  const drawings = await page.evaluate(async () => Promise.all(['dark', 'light'].map(async variant => {
    const response = await fetch('/img/muon/v1/' + variant + '.svg')
    if (!response.ok) throw Error('Missing ' + variant + ' icon')
    return new DOMParser().parseFromString(await response.text(), 'image/svg+xml').querySelector('path')?.getAttribute('d')
  })))
  expect(drawings[0]).toMatch(/^M51\.2 449\.9L76\.4 449\.9L121\.5 495\.2/)
  expect(drawings[1]).toBe(drawings[0])
  const legacy = await page.request.get(new URL('/logo_fluidd.svg', page.url()).href)
  expect(legacy.headers()['content-type'] ?? '').not.toContain('image/')
})
