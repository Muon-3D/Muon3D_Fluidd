import { readdirSync } from 'node:fs'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { OPEN_PRINTER, useNearbyPrinters } from '../fakes/blePair'

test.use({ signedIn: true, serviceWorkers: 'block' })

test('the printer toolbar holds its place across counts, text sizes and locales', async ({ page }, info) => {
  await useNearbyPrinters(page, OPEN_PRINTER)
  await page.route(`${CONSOLE}/v1/printers`, route => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: { printers: [{ id: 'p-test', name: 'Test', model: 'M1', role: 'owner', online: true, last_seen: Math.floor(Date.now() / 1000) }] }
  }))
  await page.goto('/')
  await ready(page)
  await expect(page.getByTestId('strip-online')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const locales = readdirSync('src/locales').filter(f => f.endsWith('.yaml')).map(f => f.slice(0, -5))
  expect(locales).toHaveLength(21)
  const measurements = []
  for (const width of [1024, 1023, 320]) {
    await page.setViewportSize({ width, height: 800 })
    // The pictures on the cards are sized from script, a frame or two after the window changes.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const report = await page.evaluate(async ({ width, locales }) => {
      const by = (id: string) => document.querySelector<HTMLElement>(`[data-tid="${id}"]`)!
      const rect = (id: string) => by(id).getBoundingClientRect()
      const centre = (id: string) => rect(id).top + rect(id).height / 2
      const strip = by('printers-strip')
      const failed: string[] = []
      const ids = ['page-title', 'view-grid', 'view-list', 'connect-bluetooth', 'strip-all', 'strip-online']
      if (width === 320) {
        for (const node of document.querySelectorAll<HTMLElement>('.phead h1, .phead button')) {
          node.style.fontSize = 1.5 * parseFloat(getComputedStyle(node).fontSize) + 'px'
        }
      }
      const { loadLocaleMessagesAsync } = await import(/* @vite-ignore */ ['', 'src', 'plugins', 'i18n.ts'].join('/'))
      const start = performance.now()
      for (const lang of locales) {
        if (await loadLocaleMessagesAsync(lang) !== lang) failed.push(lang)
        document.documentElement.lang = lang.replace('_', '-')
        await new Promise(requestAnimationFrame)
        const top = centre('page-title')
        if (Math.abs(centre('view-grid') - top) > 1 || Math.abs(centre('connect-bluetooth') - top) > 1 ||
          document.documentElement.scrollWidth > width || strip.scrollHeight > strip.clientHeight + 1 ||
          rect('page-title').right > rect('view-grid').left || rect('connect-bluetooth').right > width ||
          rect('view-list').right > rect('connect-bluetooth').left ||
          (width >= 1024 && (rect('connect-bluetooth').right > rect('printers-strip').left || strip.scrollWidth > strip.clientWidth)) ||
          (width >= 1024 ? Math.abs(centre('printers-strip') - top) > 1 : rect('printers-strip').top <= rect('page-title').bottom)) failed.push(lang)
      }
      const positions = () => ids.map(id => [rect(id).x, rect(id).y, rect(id).width, rect(id).height])
      const before = positions()
      for (const count of strip.querySelectorAll('.pstrip__count')) count.textContent = '100'
      await new Promise(requestAnimationFrame)
      return { width, failed, before, after: positions(), overflow: strip.scrollWidth > strip.clientWidth, ms: performance.now() - start }
    }, { width, locales })
    expect(report.failed).toEqual([])
    expect(report.after).toEqual(report.before)
    if (width === 320) expect(report.overflow).toBe(true)
    measurements.push(report)
  }
  await info.attach('toolbar probe', { body: JSON.stringify(measurements), contentType: 'application/json' })
})
