/**
 * KAN-14243: a start that takes long says what to do, from index.html alone, in
 * two steps. The test sets the CSS animations' clock instead of waiting.
 */
import { test, expect, ready, PRINTER } from '../fixtures'
import startup from '../../vite.config.startup'
import type { Page } from '@playwright/test'

/** The delays in index.html. */
const EARLY_AT = 8_000
const LATE_AT = 25_000
const EARLY = 'Control is still loading. To stop a printer now, use its own screen or unplug it.'
const LATE = "Control isn't loading. To stop a printer, use its own screen or unplug it."
const APP = /\/src\/main\.ts/

const early = (page: Page) => page.getByText(EARLY)
const late = (page: Page) => page.getByText(LATE)
const again = (page: Page) => page.getByRole('link', { name: 'Load again' })
const at = (page: Page, time: number) => page.locator('.muon-stuck').evaluate((el, time) => {
  for (const animation of el.getAnimations({ subtree: true })) {
    animation.pause()
    animation.currentTime = time
  }
}, time)

/** What the alert holds for a screen reader, which is what can be seen. */
const says = (page: Page, text: string) => expect(page.locator('.muon-stuck[role=alert]')).toHaveText(text, { useInnerText: true })

async function silent (page: Page) {
  await expect(early(page)).toBeHidden()
  await expect(late(page)).toBeHidden()
  await expect(again(page)).toBeHidden()
}

async function bothSteps (page: Page) {
  await expect(page.locator('#muon-loader')).toBeAttached()
  await at(page, EARLY_AT - 100)
  await silent(page)
  await says(page, '')
  await at(page, EARLY_AT + 100)
  await expect(early(page)).toBeVisible()
  await expect(late(page)).toBeHidden()
  await expect(again(page)).toBeHidden()
  await says(page, EARLY)
  const first = await early(page).boundingBox()
  await at(page, LATE_AT - 100)
  await expect(early(page)).toBeVisible()
  await expect(late(page)).toBeHidden()
  await at(page, LATE_AT + 100)
  await expect(early(page)).toBeHidden()
  await expect(late(page)).toBeVisible()
  await expect(again(page)).toBeVisible()
  await says(page, `${LATE}\nLoad again`)
  expect((await late(page).boundingBox())!.y).toBe(first!.y)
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

test('an app script that never answers: the page says what to do, and Load again loads it', async ({ page }) => {
  await page.route(APP, () => new Promise<void>(() => {}))
  await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
  await bothSteps(page)
  await page.unroute(APP)
  await again(page).click()
  await ready(page)
  await silent(page)
})

/** The page knows of these: it loads once more by itself, as a build does, and then nobody has to wait for the words (start-comes-again-14243). */
const broken = {
  'answers 404': (page: Page) => page.route(APP, route => route.fulfill({ status: 404, body: 'gone' })),
  'throws while starting': (page: Page) => page.route(APP, route => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("no start")' }))
}

for (const [how, breakIt] of Object.entries(broken)) {
  test(`an app script that ${how}: the page says at once what to do, and Load again loads it`, async ({ page }) => {
    await breakIt(page)
    await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
    await expect(late(page)).toBeVisible({ timeout: 15_000 })
    await expect(early(page)).toBeHidden()
    await says(page, `${LATE}\nLoad again`)
    await page.unroute(APP)
    await again(page).click()
    await ready(page)
    await silent(page)
  })
}

test('a slow, healthy start never shows it', async ({ page }) => {
  await page.addInitScript(() => {
    const look = () => {
      for (const el of document.querySelectorAll('.muon-stuck__box, .muon-stuck p, .muon-stuck a')) {
        if (el.getClientRects().length && getComputedStyle(el).visibility === 'visible') (window as any).__shown = true
      }
      requestAnimationFrame(look)
    }
    look()
  })
  const release = await holdApp(page)
  await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
  await expect(page.locator('#muon-loader')).toBeAttached()
  await at(page, EARLY_AT - 3000)
  await silent(page)
  release()
  await ready(page)
  await silent(page)
  expect(await page.evaluate(() => (window as any).__shown)).toBeUndefined()
})

for (const [when, time, words] of [['between the two steps', 12_000, EARLY], ['after the second step', LATE_AT + 100, LATE]] as const) {
  test(`the app arriving ${when} takes the words away`, async ({ page }) => {
    const release = await holdApp(page)
    await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
    await expect(page.locator('#muon-loader')).toBeAttached()
    await at(page, time)
    await expect(page.getByText(words)).toBeVisible()
    release()
    await ready(page)
    await silent(page)
  })
}

test('a mounted app still covered: the words go at once, and the first line comes back 8 s later', async ({ page }) => {
  // Whatever it is that keeps the loader there: here it cannot be taken away.
  await page.addInitScript(() => {
    const add = DOMTokenList.prototype.add
    DOMTokenList.prototype.add = function (...names: string[]) { add.apply(this, names.filter(name => name !== 'muon-loader--gone')) }
    const remove = Element.prototype.remove
    Element.prototype.remove = function () { if (this.id !== 'muon-loader' && !this.classList.contains('muon-stuck')) remove.call(this) }
  })
  const release = await holdApp(page)
  await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
  await expect(page.locator('#muon-loader')).toBeAttached()
  await at(page, EARLY_AT + 4000)
  await expect(early(page)).toBeVisible()
  release()
  await expect(page.locator('.muon-shell')).toBeAttached({ timeout: 60_000 })
  await silent(page)
  await at(page, EARLY_AT - 100)
  await silent(page)
  for (const time of [EARLY_AT + 100, LATE_AT + 100]) {
    await at(page, time)
    await expect(early(page)).toBeVisible()
    await expect(late(page)).toBeHidden()
    await expect(again(page)).toBeHidden()
    await says(page, EARLY)
  }
  await expect(page.locator('#muon-loader')).toBeAttached()
})

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })
  test('the two steps come at the same times', async ({ page }) => {
    await holdApp(page)
    await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
    await page.evaluate(() => document.documentElement.classList.add('m3d-reduced-motion'))
    const delays = await page.locator('.muon-stuck').evaluate(el => el.getAnimations({ subtree: true }).map(a => a.effect!.getComputedTiming().delay).sort((a, b) => a! - b!))
    expect(delays).toEqual([EARLY_AT, EARLY_AT, LATE_AT, LATE_AT, LATE_AT])
    await bothSteps(page)
  })
})

test.describe('with script switched off', () => {
  test.use({ javaScriptEnabled: false })
  test('the two steps come all the same, and Load again is a link', async ({ page }) => {
    let loads = 0
    page.on('request', request => { if (request.isNavigationRequest()) loads++ })
    await page.goto(`${PRINTER}/`)
    await bothSteps(page)
    await again(page).click()
    await expect.poll(() => loads).toBe(2)
  })
})

test('a build whose start has failed says so at once: one message, with Load again', async ({ page, baseURL }) => {
  // The dev page with the build's own start-up script in it, and an entry file that is not there.
  const source = await (await page.request.get(`${baseURL}/`)).text()
  const entry = '<script type="module" crossorigin src="/assets/gone.js"></script>'
  const transform = (startup().transformIndexHtml as any).handler
  const html = transform(source.replace(/<script type="module"[^>]*><\/script>/g, '').replace('</head>', `${entry}</head>`), {})
  let loads = 0
  await page.route(`${baseURL}/**`, route => route.request().isNavigationRequest()
    ? (loads++, route.fulfill({ contentType: 'text/html', body: html }))
    : route.abort())
  await page.goto(`${PRINTER}/`)
  // One reload by itself first (KAN-9641), then the words, long before their own time.
  await expect(late(page)).toBeVisible({ timeout: 6000 })
  await expect(again(page)).toBeVisible()
  await expect(early(page)).toBeHidden()
  await says(page, `${LATE}\nLoad again`)
  await expect(page.locator('body')).not.toContainText("couldn't load")
  const before = loads
  await again(page).click()
  await expect.poll(() => loads).toBeGreaterThan(before)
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
    await bothSteps(page)

    const look = await page.locator('.muon-stuck__late').evaluate(el => ({
      size: getComputedStyle(el).fontSize,
      color: getComputedStyle(el).color,
      background: getComputedStyle(el.parentElement!).backgroundColor
    }))
    expect(look).toEqual(theme === 'dark'
      ? { size: '32px', color: 'rgb(245, 245, 247)', background: 'rgb(20, 20, 20)' }
      : { size: '32px', color: 'rgb(29, 29, 31)', background: 'rgb(242, 242, 247)' })
    await expect(late(page)).toBeInViewport({ ratio: 1 })
    await expect(again(page)).toBeInViewport({ ratio: 1 })

    await again(page).click()
    await expect.poll(() => loads).toBe(2)
  })
}
