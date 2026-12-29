import type { Locator, Page } from '@playwright/test'
import { expect, test } from '../fixtures'
import { useAppearance } from '../theme'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'
import { threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })

const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [768, 1024], [1280, 800]]
const actions = (page: Page) => [page.getByTestId('stop-try-again'), page.getByTestId('stop-close')]

async function settle (page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    await frame()
    await frame()
    await Promise.all(document.getAnimations()
      .filter(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
      .map(a => a.finished.catch(() => {})))
    await frame()
  })
}

async function notice (page: Page) {
  await page.evaluate(async () => {
    const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
    Object.assign(stopState, { phase: 'failed', printerName: 'M1', why: 'unconfirmed', trying: false })
  })
  await expect(page.getByTestId('stop-try-again')).toBeVisible()
  await settle(page)
}

async function keyboard (page: Page) {
  // Keep the layout viewport unchanged, as on a phone with the keyboard up.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: Math.round(innerHeight * 0.58) })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  // A resize during the opening press is applied after its 600 ms interval.
  await page.waitForTimeout(610)
  await settle(page)
}

async function hit (target: Locator) {
  await expect(target).toBeVisible()
  const sample = await target.evaluate(el => {
    const r = el.getBoundingClientRect()
    const view = window.visualViewport!
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const top = document.elementFromPoint(x, y)
    const edge = document.querySelector('.stop-notice')?.getBoundingClientRect().bottom
    return {
      x,
      y,
      edge,
      inside: r.top >= view.offsetTop && r.bottom <= view.offsetTop + view.height &&
        r.left >= view.offsetLeft && r.right <= view.offsetLeft + view.width,
      received: el.contains(top),
      by: top?.closest('[data-tid]')?.getAttribute('data-tid') ?? top?.tagName
    }
  })
  console.log(String(target), JSON.stringify(sample))
  expect.soft(sample, String(target)).toMatchObject({ inside: true, received: true })
}

async function check (page: Page, ...targets: Locator[]) {
  await settle(page)
  for (const el of [...targets, ...actions(page)]) await hit(el)
}

async function read (page: Page) {
  const text = page.locator('.stop-notice__text')
  const positions = () => Promise.all(actions(page).map(el => el.boundingBox()))
  const before = await positions()
  const result = await text.evaluate(el => {
    const r = el.getBoundingClientRect()
    const scroll = window.scrollY
    el.scrollTop = 0
    const start = el.firstElementChild!.getBoundingClientRect().top
    el.scrollTop = el.scrollHeight
    const end = el.lastElementChild!.getBoundingClientRect().bottom
    const inside = start >= r.top - 1 && end <= r.bottom + 1 && el.scrollWidth <= el.clientWidth
    const scrolled = el.scrollTop
    return { inside, scrolled, pageStill: scroll === window.scrollY, overflow: getComputedStyle(el).overflowY }
  })
  expect(result).toMatchObject({ inside: true, pageStill: true, overflow: 'auto' })
  await settle(page)
  expect(await positions()).toEqual(before)
  await text.evaluate(el => { el.scrollTop = 0 })
  return result.scrolled
}

for (const [width, height] of sizes) {
  for (const theme of ['light', 'dark'] as const) {
    for (const scale of [100, 150]) {
      test.describe(`${width}x${height} ${theme} ${scale}%`, () => {
        test.use({ viewport: { width, height }, colorScheme: theme })

        test.beforeEach(async ({ page }) => {
          await useAppearance(page, theme)
        })

        async function prepare (page: Page) {
          await expect(page.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
          if (scale === 150) {
            await page.addStyleTag({
              content: `
              html { font-size: 150% !important; }
              .stop-notice { font-size: 22.5px !important; }
              .stop-notice .cbtn, .wf__dialog button, .menu-estop__title, .home-card-menu__label { font-size: 21px !important; }
            `
            })
          }
          await settle(page)
        }

        test('search and notice actions', async ({ page, open }) => {
          await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
          await open('/wifi')
          await prepare(page)
          await notice(page)
          await page.keyboard.press('Control+k')
          const bar = page.getByTestId('command-bar')
          await bar.locator('input').fill('Emergency stop')
          const row = page.getByTestId('command-estop')
          await expect(row).toBeVisible()
          for (const raised of [false, true]) {
            if (raised) await keyboard(page)
            await check(page, headerStop(page), row, bar.getByRole('button', { name: 'Close' }))
            const scroll = await read(page)
            if (width === 320 && scale === 150) expect(scroll).toBeGreaterThan(0)
          }
        })

        test('printer switcher', async ({ page, open }) => {
          await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
          await open('/wifi')
          await prepare(page)
          await notice(page)
          const button = page.getByTestId('printer-switch').first()
          await hit(button)
          await button.click()
          const panel = page.locator(width < 600 ? '.printer-switch__sheet.v-dialog--active' : '.printer-switch__menu:visible')
          const find = panel.getByTestId('find-printer')
          await expect(find).toBeVisible()
          await check(page, headerStop(page), find)
          const dots = panel.locator('.muon-card__menu').first()
          await dots.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await check(page, headerStop(page), dots)
          await find.focus()
          await keyboard(page)
          await expect.poll(() => panel.evaluate(el => el.getBoundingClientRect().bottom <= window.visualViewport!.height + 1)).toBe(true)
          await find.evaluate(el => el.scrollIntoView({ block: 'nearest', behavior: 'instant' }))
          await check(page, headerStop(page), find)
          await dots.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await check(page, headerStop(page), dots)
        })

        test('dialog', async ({ page, open }) => {
          await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
          await open('/wifi')
          await page.getByTestId('wifi-manual').click()
          const input = page.getByTestId('wifi-manual-name').locator('input')
          await expect(input).toBeVisible()
          await prepare(page)
          await notice(page)
          const buttons = page.locator('.v-dialog--active .wf__buttons button')
          await expect(buttons).toHaveCount(2)
          await check(page, headerStop(page), input, ...await buttons.all())
          await input.focus()
          await keyboard(page)
          for (const el of [input, ...await buttons.all()]) {
            await el.evaluate(el => el.scrollIntoView({ block: 'nearest', behavior: 'instant' }))
            await check(page, headerStop(page), el)
          }
        })

        test.describe('printers', () => {
          test.use({ signedIn: true })
          for (const view of ['cards', 'list']) {
            test(view, async ({ page }) => {
              await threeNearby(page, view)
              await prepare(page)
              await notice(page)
              const dots = page.locator('.printer-more:visible')
              await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
              await check(page, dots.first())
              await read(page)
              for (const raised of [false, true]) {
                if (raised) await keyboard(page)
                for (const button of [dots.first(), dots.last()]) {
                  await button.evaluate(el => {
                    const r = el.getBoundingClientRect()
                    window.scrollBy({ top: r.y + r.height / 2 - window.visualViewport!.height / 2, behavior: 'instant' })
                  })
                  await check(page, button)
                  await button.click()
                  const row = page.locator('.menuable__content__active:visible [data-action="estop"]')
                  await expect(row).toBeVisible()
                  await check(page, row, button)
                  await page.keyboard.press('Escape')
                  await expect(row).toBeHidden()
                  await settle(page)
                }
              }
            })
          }
        })
      })
    }
  }
}

test.describe('press probe', () => {
  test.use({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })

  test('a held control keeps its place through arrival and resize', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await open('/wifi')
    await page.keyboard.press('Control+k')
    const bar = page.getByTestId('command-bar')
    await bar.locator('input').fill('Emergency stop')
    const close = bar.getByRole('button', { name: 'Close' })
    const row = page.getByTestId('command-estop')
    await expect(row).toBeVisible()
    await settle(page)
    const before = await close.boundingBox()
    await close.hover()
    await page.mouse.down()
    await notice(page)
    await check(page, close, row, headerStop(page))
    expect(await close.boundingBox()).toEqual(before)
    await page.mouse.move(1, 1)
    await page.mouse.up()
    await expect.poll(async () => (await close.boundingBox())!.y).toBeGreaterThan(before!.y)
    await check(page, close, row, headerStop(page))

    const button = page.getByTestId('stop-close')
    const at = await button.boundingBox()
    await button.hover()
    await page.mouse.down()
    await keyboard(page)
    expect(await button.boundingBox()).toEqual(at)
    await page.mouse.move(1, 1)
    await page.mouse.up()
    await expect.poll(async () => (await button.boundingBox())!.y).toBeLessThan(at!.y)
    await check(page, close, row, headerStop(page))
  })
})

test.describe('menu position', () => {
  test.use({ signedIn: true, viewport: { width: 320, height: 568 } })

  test('the open menu returns to its own position when the notice leaves', async ({ page }) => {
    await threeNearby(page, 'cards')
    await notice(page)
    await page.locator('.printer-more:visible').first().click()
    const row = page.locator('.menuable__content__active:visible [data-action="estop"]')
    await expect(row).toBeVisible()
    await check(page, row)
    const edge = await page.getByTestId('stop-notice').evaluate(el => el.getBoundingClientRect().bottom)
    expect((await row.boundingBox())!.y).toBeGreaterThan(edge)
    await page.evaluate(async () => {
      const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
      stopState.phase = 'idle'
    })
    await expect(page.locator('html')).not.toHaveClass(/has-notice/)
    await settle(page)
    await hit(row)
  })
})
