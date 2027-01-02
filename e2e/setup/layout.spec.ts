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

// A phone's keyboard shrinks the visual viewport and leaves the layout as it was.
const keyboard = (page: Page, height: number) => page.evaluate(height => {
  Object.assign(window.visualViewport!, { height })
  window.visualViewport!.dispatchEvent(new Event('resize'))
}, height)

/** Whole, above the keyboard, and with nothing over it. */
const seen = (page: Page, tid: string, room: number) => page.getByTestId(tid).evaluate((el, room) => {
  const slot = el.closest('.v-input__slot') ?? el
  const box = slot.getBoundingClientRect()
  return box.top >= 0 && box.bottom <= room + 1 && [box.top + 3, box.bottom - 3].every(y =>
    slot.contains(document.elementFromPoint(box.left + box.width / 2, y)))
}, room)

for (const [width, height, room] of [[320, 568, 240], [390, 844, 420]]) {
  test(`upright at ${width} the keyboard leaves the key and the name in view`, async ({ page }) => {
    await page.addInitScript(() => {
      const view = Object.assign(new EventTarget(), { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 })
      Object.defineProperty(window, 'visualViewport', { value: view, configurable: true })
    })
    await page.setViewportSize({ width, height })
    const printer = await setupPrinter(page)
    printer.state.capabilities.app_setup = true
    await page.goto('/setup')
    await ready(page)
    await page.getByTestId('setup-start').click()
    await page.getByTestId('wifi-HomeWiFi').click()
    const key = page.locator('.setup-frame input').first()
    await key.focus()
    await keyboard(page, room)
    await expect.poll(() => key.evaluate((el, room) => {
      const box = el.closest('.v-input__slot')!.getBoundingClientRect()
      return box.top >= 0 && box.bottom <= room + 1
    }, room)).toBe(true)
    await key.fill('correct horse battery staple')
    await keyboard(page, height)
    await page.locator('.setup-primary button').first().click()
    await page.getByTestId('join-continue').click({ timeout: 30_000 })
    await page.getByTestId('name-field').focus()
    await keyboard(page, room)
    await expect.poll(() => seen(page, 'name-field', room)).toBe(true)
    await page.getByTestId('name-save').scrollIntoViewIfNeeded()
    await expect.poll(() => seen(page, 'name-save', room)).toBe(true)
  })
}

test('the long reminder wraps, and its panel scrolls with large text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  const printer = await setupPrinter(page)
  printer.state.capabilities.app_setup = true
  await page.goto('/setup')
  await ready(page)
  await page.getByTestId('setup-start').click()
  await page.getByTestId('wifi-HomeWiFi').click()
  await page.locator('.setup-frame input').first().focus()
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%'
    const frame = (document.querySelector('.setup-frame') as unknown as { __vue__: { setupConnection: () => string } }).__vue__
    frame.setupConnection = () => 'Reconnecting to Mallow. Check the printer’s screen. If this phone left its Wi-Fi, join Muon-mallow-8a7f again.'
  })
  await expect(page.locator('.setup-frame.reminder')).toBeVisible()
  const slot = page.locator('.setup-frame .v-input__slot').first()
  // The field in use is in view when the reminder comes, and again when typing goes on.
  await expect(slot).toBeInViewport({ ratio: 0.9 })
  const line = page.locator('.setup-frame .connection')
  expect(await line.evaluate(el => [el.scrollWidth <= el.clientWidth, el.getBoundingClientRect().right <= innerWidth])).toEqual([true, true])
  for (const part of [page.locator('.setup-frame input').first(), line, page.locator('.setup-primary button').first()]) {
    await part.scrollIntoViewIfNeeded()
    await expect(part).toBeInViewport({ ratio: 0.5 })
    expect(await part.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(20)
  }
  // The page is drawn again every second. Whoever reads the reminder stays there, also with the field in use.
  await page.locator('.setup-frame input').first().focus()
  await page.waitForTimeout(400)
  const panel = page.locator('.setup-frame main')
  const at = await panel.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop })
  expect(at).toBeGreaterThan(0)
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => (document.querySelector('.setup-frame') as unknown as { __vue__: { $forceUpdate (): void } }).__vue__.$forceUpdate())
    await page.waitForTimeout(100)
  }
  expect(await panel.evaluate(el => el.scrollTop)).toBe(at)
  await page.keyboard.type('a')
  await expect(slot).toBeInViewport({ ratio: 0.9 })
})
