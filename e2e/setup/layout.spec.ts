import type { Page } from '@playwright/test'
import { expect, ready, test } from './screens'
import { setupPrinter } from '../control/setup-printer'
import { newPrinterOverBluetooth } from '../control/new-printer-fake'

test.use({ signedIn: false, serviceWorkers: 'block', reducedMotion: 'reduce' })

const sizes = [[844, 390], [667, 375], [568, 320], [844, 230]]
const edges = async (page: Page) => page.evaluate(() => [
  getComputedStyle(document.documentElement).backgroundColor,
  getComputedStyle(document.body).backgroundColor,
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')?.content
])
const stage = ['rgb(7, 9, 10)', 'rgb(7, 9, 10)', '#07090a']

for (const mode of ['light', 'dark']) {
  test(`the language picker fits the window and the sideways key page scrolls together in ${mode}`, async ({ page }) => {
    await page.addInitScript(mode => {
      localStorage.setItem('muon3d.appearance', JSON.stringify({ mode }))
      localStorage.setItem('muon3d.theme', mode)
    }, mode)
    const printer = await setupPrinter(page)
    printer.state.capabilities.app_setup = true
    await page.goto('/setup')
    await ready(page)
    const picker = page.locator('.muon-setup__language select')
    const shell = page.locator('.muon-setup')
    await expect(picker).toBeVisible()
    await expect(page.getByTestId('setup-start')).toBeVisible()
    // The pale sheet reaches the lower edge on an upright phone. The top stays dark.
    const sheet = mode === 'light' && page.viewportSize()!.width < 900
    await expect.poll(() => edges(page)).toEqual(sheet ? ['rgb(7, 9, 10)', 'rgb(246, 247, 247)', '#f6f7f7'] : stage)
    for (const [width, height] of [[390, 844], ...sizes]) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => shell.evaluate(el => [
        el.clientHeight, el.scrollHeight, document.documentElement.scrollHeight
      ])).toEqual([height, height, height])
      await expect(picker).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId('setup-start')).toBeInViewport({ ratio: 1 })
    }

    await page.getByTestId('setup-start').click()
    await page.getByTestId('wifi-HomeWiFi').click()
    await expect(page.getByTestId('wifi-key')).toBeFocused()
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await expect(shell).toHaveCSS('height', height + 'px')
      await expect(page.locator('.setup-stage')).toHaveCount(0)
      const result = await shell.evaluate(el => {
        const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect()
        el.scrollTop = 0
        const parts = ['.muon-setup__header', '.setup-frame header', '.progress', 'h1', '.v-input', '[data-tid=wifi-connect]', 'footer']
        const before = parts.map(rect)
        const nested = [...el.querySelectorAll('.setup-frame, main, .copy, footer')].filter(node => getComputedStyle(node).overflowY !== 'visible')
        el.scrollTop = el.scrollHeight
        return {
          ordered: before.every((box, i) => !i || box.top >= before[i - 1].bottom - 1),
          together: parts.every((selector, i) => Math.abs(before[i].top - rect(selector).top - el.scrollTop) <= 1),
          end: rect('footer').bottom <= innerHeight + 1,
          scrolled: el.scrollTop > 0,
          nested: nested.length
        }
      })
      expect(result).toMatchObject({ ordered: true, together: true, end: true, nested: 0 })
      if (height === 230) expect(result.scrolled).toBe(true)
    }
    await page.setViewportSize({ width: 844, height: 150 })
    await page.getByTestId('wifi-key').pressSequentially('sample')
    await expect(shell.locator('.v-input__slot')).toBeInViewport({ ratio: 1 })
  })
}

test('the knob stays beside the instructions on a short screen', async ({ page }) => {
  await page.goto('/e2e/setup/harness.html?state=press')
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => page.evaluate(() => {
      const picture = document.querySelector('.setup-stage')?.getBoundingClientRect()
      const heading = document.querySelector('h1')?.getBoundingClientRect()
      const knob = document.querySelector('.press')?.getBoundingClientRect()
      return !!(picture && heading && knob && picture.right <= heading.left && picture.bottom > heading.top &&
        knob.height > 0 && knob.top >= picture.top && knob.bottom <= picture.bottom && picture.bottom <= innerHeight)
    })).toBe(true)
  }
})

test('closing Bluetooth setup restores the list background and browser tint', async ({ page }) => {
  await newPrinterOverBluetooth(page)
  await page.goto('/')
  await ready(page)
  const original = await edges(page)
  expect(original).not.toEqual(stage)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await page.getByTestId('found-set-up').click()
  await expect(page.getByTestId('ble-sas')).toBeVisible()
  await expect.poll(() => edges(page)).toEqual(stage)
  await page.getByTestId('ble-setup-close').click()
  await expect.poll(() => edges(page)).toEqual(original)
})

test('a small upright phone with its keyboard open keeps the name field whole, and a long status wraps', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const printer = await setupPrinter(page)
  printer.state.capabilities.app_setup = true
  await page.goto('/setup')
  await ready(page)
  await page.getByTestId('setup-start').click()
  await page.getByTestId('wifi-HomeWiFi').click()
  const field = page.locator('.setup-frame input').first()
  // The keyboard leaves 240 px.
  await page.setViewportSize({ width: 320, height: 240 })
  await field.focus()
  await field.scrollIntoViewIfNeeded()
  await expect(field).toBeInViewport({ ratio: 1 })
  const free = await field.evaluate(el => {
    const slot = el.closest('.v-input__slot')!
    const box = slot.getBoundingClientRect()
    return [box.top + 2, box.bottom - 2].every(y => slot.contains(document.elementFromPoint(box.left + box.width / 2, y)))
  })
  expect(free).toBe(true)
  const join = page.locator('.setup-primary button').first()
  await join.scrollIntoViewIfNeeded()
  await expect(join).toBeInViewport({ ratio: 0.98 })

  await page.setViewportSize({ width: 320, height: 568 })
  const line = page.locator('.setup-frame .connection').first()
  const fits = await line.evaluate(el => {
    el.textContent = 'Reconnecting to Mallow. Check the printer’s screen. If this phone left its Wi-Fi, join Muon-mallow-8a7f again.'
    return [el.scrollWidth <= el.clientWidth, el.getBoundingClientRect().right <= innerWidth, el.clientHeight > 40]
  })
  expect(fits).toEqual([true, true, true])
})
