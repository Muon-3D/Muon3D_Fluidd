/** KAN-14203. Use the real notices and menus, and hit-test the very point a person presses. */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '../fixtures'
import { useAppearance } from '../theme'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'
import { threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })

const sizes = [[320, 568], [375, 812], [1280, 800]] as const
const counts = [1, 2, 3] as const
const messages = '.stop-notice, .m3-toast, .upload-progress'
const stack = (page: Page) => page.locator('.message-stack')
const firstEntry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem').first()

/** Display fixtures only. Sending a stop and deciding its outcome have their own suites. */
async function addMessage (page: Page, count: number) {
  await page.evaluate(async n => {
    const load = (path: string) => import(/* @vite-ignore */ ['', 'src', ...path.split('/')].join('/'))
    if (n === 1) {
      const { stopState } = await load('services/control/emergency-stop.ts')
      Object.assign(stopState, { phase: 'failed', printerName: 'M1', why: 'unconfirmed', trying: false })
    } else if (n === 2) {
      const { EventBus } = await load('eventBus.ts')
      EventBus.$emit('File saved', { type: 'success', timeout: 0 })
    } else {
      const { default: store } = await load('store/index.ts')
      store.commit('files/setUpdateFileDownload', {
        filepath: 'part.gcode', loaded: 40, size: 100, percent: 40, speed: 10, abortController: new AbortController()
      })
    }
  }, count)
  await expect(stack(page).locator(messages)).toHaveCount(count)
  await expect(stack(page).locator(messages).first()).toHaveAttribute('data-tid', 'stop-notice')
  await expect(page.getByTestId('stop-notice')).toHaveAttribute('aria-live', 'assertive')
  await expect.poll(() => stack(page).evaluate(el => {
    const box = el.getBoundingClientRect()
    const tabs = document.querySelector('.app-tab-bar__tabs')?.getBoundingClientRect().top ?? innerHeight
    const header = document.querySelector('.app-header')!.getBoundingClientRect().bottom
    const edge = Math.min(tabs, visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight)
    return box.width > 0 && box.top > header && Math.abs(edge - 8 - box.bottom) < 1
  })).toBe(true)
  await onTop(page.getByTestId('stop-try-again'))
  if (count > 1) {
    const more = stack(page).locator('.message-stack__more')
    for (const item of await more.locator(messages).all()) {
      await expect(item).toHaveAttribute('role', 'status')
      // Each message can be read even when the whole stack is taller than its space.
      await item.evaluate(el => {
        const list = el.closest('.message-stack__more')!
        list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - 2
      })
      await expect(item).toBeInViewport()
      await onTop(page.getByTestId('stop-try-again'))
    }
  }
}

/** Never scroll past something that stands on the target and never retry a press. */
async function onTop (target: Locator) {
  await expect.poll(() => target.evaluate(el => {
    const box = el.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    const top = document.elementFromPoint(x, y)
    const bottom = visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight
    return box.width > 0 && box.height > 0 && y < bottom && el.contains(top) && !el.closest('[inert]')
  }), { message: String(target) }).toBe(true)
}

async function largeText (page: Page) {
  await page.addStyleTag({
    content: `
    html { font-size: 150% !important; }
    .message-stack, .message-stack :is(.stop-notice, .m3-toast, button),
    .wf__dialog button, .menu-estop__title, .home-card-menu__label { font-size: 21px !important; }
  `
  })
}

async function everyMenu (page: Page, touch: boolean) {
  const all = page.locator('.printer-more')
  const count = await all.count()
  expect(count).toBeGreaterThanOrEqual(3)
  for (let i = 0; i < count; i++) {
    const dots = all.nth(i)
    // Include dots level with the messages, not only ones scrolled above them.
    await dots.evaluate(el => {
      const bar = document.querySelector('.message-stack')!.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      const y = Math.min(bar.top + bar.height / 2, innerHeight - r.height)
      window.scrollBy({ top: r.top + r.height / 2 - y, behavior: 'instant' })
    })
    await onTop(dots)
    const box = (await dots.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    const first = firstEntry(page)
    await expect(first).toHaveAccessibleName(/^Emergency stop/)
    await onTop(first)
    await page.keyboard.press('Escape')
    await expect(firstEntry(page)).toHaveCount(0)
  }
  await expect(all).toHaveCount(count)
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect.poll(() => all.last().evaluate(el => {
    const card = el.closest('.hcard, .tile, .nearby-card, .row, .now')!
    return card.getBoundingClientRect().bottom <= document.querySelector('.message-stack')!.getBoundingClientRect().top
  }), { message: 'the end of the last card scrolls clear' }).toBe(true)
}

async function checkDialog (page: Page) {
  const dialog = page.locator('.v-dialog--active')
  await expect(dialog).toBeVisible()
  const buttons = dialog.locator('button:visible')
  expect(await buttons.count()).toBeGreaterThanOrEqual(2)
  for (const button of await buttons.all()) {
    await button.evaluate(el => {
      const panel = el.closest('.v-dialog')!
      panel.scrollTop += el.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom + 4
    })
    await onTop(button)
  }
  await onTop(headerStop(page))
  await onTop(page.getByTestId('stop-try-again'))
}

/** A software keyboard changes the visual viewport without resizing the layout viewport. */
async function keyboard (page: Page, height: number) {
  await page.evaluate(height => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: height })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  }, height)
  await expect.poll(() => stack(page).evaluate(el => Math.round(el.getBoundingClientRect().bottom))).toBe(height - 8)
}

for (const [width, height] of sizes) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`${width} × ${height} in ${theme}`, () => {
      test.use({ viewport: { width, height }, colorScheme: theme })
      test.beforeEach(async ({ page, isMobile }) => {
        test.skip(Boolean(isMobile) !== (width < 600), 'Use touch for phones and the desktop project for the wide view')
        await useAppearance(page, theme)
      })

      test.describe('All printers', () => {
        test.use({ signedIn: true })
        for (const view of ['cards', 'list']) {
          test(`${view} with one, two and three messages`, async ({ page, hasTouch }) => {
            await threeNearby(page, view)
            await expect(page.locator('.v-application')).toHaveClass(new RegExp('theme--' + theme))
            for (const count of counts) {
              await addMessage(page, count)
              await everyMenu(page, hasTouch)
              await expect(stack(page).locator(messages)).toHaveCount(count)
            }
            await largeText(page)
            await everyMenu(page, hasTouch)
            // Also exercise phones where opening the keyboard resizes the layout viewport.
            if (hasTouch) {
              await page.setViewportSize({ width, height: Math.round(height * 0.64) })
              await everyMenu(page, hasTouch)
            }
            await onTop(page.getByTestId('stop-try-again'))
          })
        }
      })

      test('the stop in the search dialog stays in reach above the messages', async ({ page, open }) => {
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await open('/wifi')
        await expect(headerStop(page)).toBeEnabled()
        await page.keyboard.press('Control+k')
        const search = page.getByTestId('command-bar')
        await search.locator('input').fill('Emergency stop')
        const stop = page.getByTestId('command-estop')
        await expect(stop).toBeVisible()
        for (const count of counts) {
          await addMessage(page, count)
          await onTop(stop)
          await onTop(headerStop(page))
        }
        await largeText(page)
        await keyboard(page, Math.round(height * 0.58))
        await onTop(stop)
        await onTop(headerStop(page))
        await onTop(search.getByRole('button', { name: 'Close' }))
      })

      test('the printer header, dialog and keyboard with one, two and three messages', async ({ page, open }) => {
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await open('/wifi')
        await expect(page.locator('.v-application')).toHaveClass(new RegExp('theme--' + theme))
        await onTop(headerStop(page))
        await page.getByTestId('wifi-manual').click()
        await expect(page.getByTestId('wifi-manual-name')).toBeVisible()
        for (const count of counts) {
          await addMessage(page, count)
          await checkDialog(page)
        }
        await largeText(page)
        await checkDialog(page)
        await page.getByTestId('wifi-manual-name').focus()
        await keyboard(page, Math.round(height * 0.58))
        await checkDialog(page)
        await expect(stack(page).locator(messages)).toHaveCount(3)
      })
    })
  }
}

test('KAN-14203 probe: header hit and frame intervals during a transfer', async ({ page, open }, info) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/wifi')
  await onTop(headerStop(page))
  await addMessage(page, 1)
  await addMessage(page, 2)
  const samples = await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const stop = document.querySelector('[data-tid="header-stop"]')!
    const samples = []
    let previous = performance.now()
    for (let i = 0; i < 24; i++) {
      store.commit('files/setUpdateFileUpload', { filepath: 'part.gcode', size: 100, loaded: i, percent: i })
      const frame = await new Promise<number>(resolve => requestAnimationFrame(resolve))
      const r = stop.getBoundingClientRect()
      const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      samples.push({ ms: frame - previous, hit: stop.contains(target) })
      previous = frame
    }
    return samples
  })
  await info.attach('frames', { body: JSON.stringify(samples), contentType: 'application/json' })
  expect(samples.every(frame => frame.hit)).toBe(true)
  await expect(stack(page).getByTestId('upload-progress')).toBeVisible()
  await onTop(page.getByTestId('stop-try-again'))
})
