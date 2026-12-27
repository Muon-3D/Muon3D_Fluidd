/**
 * KAN-14243: a page that stays on its loading screen says what to do, from
 * index.html alone. The test moves the CSS animation's clock instead of waiting.
 */
import { test, expect, ready, PRINTER } from '../fixtures'
import type { Page } from '@playwright/test'

/** The delay in index.html. */
const AFTER = 25_000
const WORDS = "Control isn't loading. To stop a printer, use its own screen or unplug it."
const APP = /\/src\/main\.ts/

const words = (page: Page) => page.getByText(WORDS)
const again = (page: Page) => page.getByRole('link', { name: 'Load again' })
const at = (page: Page, time: number) => page.locator('.muon-stuck__box').evaluate((el, time) => {
  const animation = el.getAnimations()[0]
  animation.currentTime = time
}, time)

async function appearsOnTime (page: Page) {
  await expect(page.locator('#muon-loader')).toBeAttached()
  await at(page, AFTER - 1000)
  await expect(words(page)).toBeHidden()
  await expect(again(page)).toBeHidden()
  await at(page, AFTER)
  await expect(words(page)).toBeVisible()
  await expect(page.getByRole('alert')).toContainText(WORDS)
  await expect(again(page)).toBeVisible()
}

/** Holds the app's script until release. */
async function holdApp (page: Page) {
  let release: () => void = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(APP, async route => {
    await held
    await route.fallback()
  })
  return () => release()
}

const broken = {
  'never answers': (page: Page) => page.route(APP, () => new Promise<void>(() => {})),
  'answers 404': (page: Page) => page.route(APP, route => route.fulfill({ status: 404, body: 'gone' })),
  'throws while starting': (page: Page) => page.route(APP, route => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("no start")' }))
}

for (const [how, breakIt] of Object.entries(broken)) {
  test(`an app script that ${how}: the page says what to do, and Load again loads it`, async ({ page }) => {
    await breakIt(page)
    await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
    await appearsOnTime(page)
    await page.unroute(APP)
    await again(page).click()
    await ready(page)
    await expect(words(page)).toBeHidden()
  })
}

test('a slow, healthy start never shows it', async ({ page }) => {
  await page.addInitScript(() => {
    const look = () => {
      const box = document.querySelector('.muon-stuck__box')
      if (box && box.getClientRects().length && getComputedStyle(box).visibility === 'visible') (window as any).__shown = true
      requestAnimationFrame(look)
    }
    look()
  })
  const release = await holdApp(page)
  await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
  await expect(page.locator('#muon-loader')).toBeAttached()
  await at(page, AFTER - 5000)
  await expect(words(page)).toBeHidden()
  release()
  await ready(page)
  await expect(words(page)).toBeHidden()
  expect(await page.evaluate(() => (window as any).__shown)).toBeUndefined()
})

test('the app arriving after the words appeared takes them away', async ({ page }) => {
  const release = await holdApp(page)
  await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
  await appearsOnTime(page)
  release()
  await ready(page)
  await expect(words(page)).toBeHidden()
  await expect(again(page)).toBeHidden()
})

for (const [scheme, theme] of [['http', 'dark'], ['https', 'light']]) {
  test(`over ${scheme}, ${theme}, with nothing but the page: readable, also at twice the text size`, async ({ page, baseURL }) => {
    const origin = baseURL!.replace('http:', `${scheme}:`)
    const html = await (await page.request.get(`${baseURL}/`)).text()
    let loads = 0
    await page.route(`${origin}/**`, route => route.request().isNavigationRequest()
      ? (loads++, route.fulfill({ contentType: 'text/html', body: html }))
      : route.abort())
    await page.addInitScript(theme => { try { localStorage.setItem('muon3d.theme', theme) } catch {} }, theme)
    const client = await page.context().newCDPSession(page)
    await client.send('Page.enable')
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
    await page.goto(`${origin}${PRINTER}/`, { waitUntil: 'commit' })
    await appearsOnTime(page)

    const look = await page.locator('.muon-stuck p').evaluate(el => ({
      size: getComputedStyle(el).fontSize,
      color: getComputedStyle(el).color,
      background: getComputedStyle(el.parentElement!).backgroundColor
    }))
    expect(look).toEqual(theme === 'dark'
      ? { size: '32px', color: 'rgb(245, 245, 247)', background: 'rgb(20, 20, 20)' }
      : { size: '32px', color: 'rgb(29, 29, 31)', background: 'rgb(242, 242, 247)' })
    await expect(words(page)).toBeInViewport({ ratio: 1 })
    await expect(again(page)).toBeInViewport({ ratio: 1 })

    await again(page).click()
    await expect.poll(() => loads).toBe(2)
  })
}
