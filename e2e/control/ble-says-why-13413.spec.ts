/**
 * KAN-13413, as a person met it on 24 Dec 2026: pressed "Connect over Bluetooth", chose Maple, and stood at the list again
 * without a word; three presses out of four on one Windows computer. A connection that is lost as it comes up is made
 * again on the same press, and one that comes to nothing says why, in sight, with a "Try again" that opens the browser's
 * own list. The radio and the wasm client are faked at their edges (e2e/fakes/blePair.ts).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MAPLE, useNearbyPrinters } from '../fakes/blePair'

test.use({ signedIn: false, serviceWorkers: 'block' })

const asks = (page: Page) => page.evaluate(() => (window as any).__bluetoothAsks.length as number)
const fake = (page: Page, set: Record<string, unknown>) => page.evaluate(set => { Object.assign((window as any).__e2ePair, set) }, set)

/** The list with the Bluetooth button in its header, as it is once this browser has heard a printer. */
async function list (page: Page) {
  await useNearbyPrinters(page, MAPLE, { advertise: true })
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await expect(page.getByTestId('connect-bluetooth')).toBeVisible()
  // The connection the search was read over is let go of after a few seconds.
  await expect.poll(() => page.evaluate(() => (window as any).__e2ePair.linkUp()), { timeout: 10_000 }).toBe(false)
}

// Every first connection on one Windows computer ended after a quarter of a second (24 Dec 2026, 13 times in 10 openings).
test('the first link is lost right away: tried again within the same press, the person sees no failure', async ({ page }) => {
  await list(page)
  await fake(page, { lose: 1 })
  await page.evaluate(() => {
    const w = window as any
    w.__failures = []
    const look = () => {
      for (const el of document.querySelectorAll<HTMLElement>('[role=alert], [data-tid="route-problem"], [data-tid="nearby-error"], [data-tid="activation-error"], [data-tid="flash-message"]')) {
        if (el.innerText.trim()) w.__failures.push(el.innerText.trim())
      }
      if (/dropped|couldn't|failed|try again/i.test(document.body.innerText)) w.__failures.push(document.body.innerText.match(/.*(dropped|couldn't|failed|try again).*/i)![0])
    }
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true })
  })
  const before = await asks(page)
  await page.getByTestId('connect-bluetooth').click()
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/, { timeout: 30_000 })
  await expect.poll(() => page.evaluate(() => (window as any).__e2ePair.linkUp())).toBe(true)
  expect(await asks(page) - before).toBe(1)
  expect(await page.evaluate(() => (window as any).__failures)).toEqual([])
})

test('KAN-13413: a connection lost four times as it comes up still opens the printer, on one press', async ({ page }) => {
  await list(page)
  await fake(page, { lose: 4 })
  const before = await asks(page)
  await page.getByTestId('connect-bluetooth').click()
  await expect(page.getByTestId('bluetooth-progress')).toContainText('Still connecting to Maple over Bluetooth (try', { timeout: 10_000 })
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/, { timeout: 30_000 })
  expect(await asks(page) - before).toBe(1)
  // Never through a link the computer brought back by itself: nothing on it answers.
  expect(await page.evaluate(() => (window as any).__e2ePair.connects.old)).toBe(0)
})

test('KAN-13413: one that never holds says so where the person looks, and "Try again" opens the list and the printer', async ({ page }) => {
  test.setTimeout(120_000)
  await list(page)
  await fake(page, { lose: 1000 })
  await page.getByTestId('connect-bluetooth').click()
  const said = page.getByTestId('nearby-error')
  await expect(said).toContainText("Maple's Bluetooth connection dropped", { timeout: 60_000 })
  await expect(said).toBeInViewport()
  expect(new URL(page.url()).pathname).toBe('/')
  const before = await asks(page)
  await fake(page, { lose: 0 })
  await said.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/, { timeout: 30_000 })
  expect(await asks(page) - before).toBe(1)
})

// 24 Dec 2026: "Bluetooth dropped" and a button to press, for a link that is there again a second later.
test('KAN-13413: a link lost on the printer\'s page is made again by itself, and nothing that was asked is asked twice', async ({ page }) => {
  await list(page)
  await fake(page, { lose: 0 })
  await page.getByTestId('connect-bluetooth').click()
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/, { timeout: 30_000 })
  const scripts = () => page.evaluate(() => ((window as any).__e2ePair.scripts ?? []).filter((s: string) => s.includes('M117 once')).length as number)
  await expect(async () => {
    await page.evaluate(async () => {
      const m = await import(/* @vite-ignore */ ['', 'src', 'api', 'socketActions.ts'].join('/'))
      await m.SocketActions.printerGcodeScript('M117 once')
    })
    expect(await scripts()).toBeGreaterThan(0)
  }).toPass({ timeout: 20_000 })
  const before = { asks: await asks(page), scripts: await scripts() }
  await page.evaluate(() => { const s = (window as any).__e2ePair; s.lose = 2; s.cutLink() })
  await expect(page.getByTestId('bluetooth-remaking')).toHaveText('Reconnecting to Maple…', { timeout: 10_000 })
  await expect(page.getByTestId('bluetooth-remaking')).toHaveCount(0, { timeout: 40_000 })
  await expect(page.getByTestId('bluetooth-dropped-reason')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as any).__e2ePair.linkUp())).toBe(true)
  expect(await asks(page)).toBe(before.asks)
  expect(await scripts()).toBe(before.scripts)
})

test('KAN-13413: another device holds the printer: said by its name, in sight, with a "Try again" that opens the list', async ({ page }) => {
  await list(page)
  await fake(page, { taken: true })
  await page.getByTestId('connect-bluetooth').click()
  const said = page.getByTestId('route-problem')
  await expect(said).toContainText('Another device may be connected to it', { timeout: 40_000 })
  await expect(said).toContainText('Maple')
  await expect(said).toBeInViewport()
  const before = await asks(page)
  await fake(page, { taken: false })
  await said.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL(/\/maple-e5ca(\/|$)/, { timeout: 30_000 })
  expect(await asks(page) - before).toBe(1)
})
