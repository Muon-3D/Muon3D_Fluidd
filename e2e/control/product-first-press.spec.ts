import { test, expect, PRINTER, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

for (const printerHosted of [false, true]) {
  test.describe(printerHosted ? 'printer origin' : 'hosted Control', () => {
    test.use({ printerHosted })

    for (const action of ['open', 'Escape', 'elsewhere', 'expire'] as const) {
      test(`first product press with the selector file held back — ${action}`, async ({ page, isMobile }, info) => {
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        let release!: () => void
        const held = new Promise<void>(resolve => { release = resolve })
        await page.route(url => url.pathname.endsWith('/SuiteSelector.vue'), async route => {
          await held
          await route.fallback()
        })
        const early = page.getByTestId('suite-selector-loading')
        const stop = page.getByTestId('header-stop')
        const menu = page.getByTestId('suite-menu')
        try {
          await page.goto(`${PRINTER}/jobs`, { waitUntil: 'commit' })
          await ready(page)
          await expect(early).toHaveAccessibleName('Muon3D Control: switch product')
          await stop.click({ trial: true })
          await early.evaluate(button => {
            button.addEventListener('click', () => performance.mark('product-press'), { once: true })
          })
          if (isMobile) await early.tap()
          else await early.click()
          if (action === 'Escape') await page.keyboard.press('Escape')
          if (action === 'elsewhere') await page.getByTestId('printer-switch').click()
          if (action === 'expire') await page.waitForTimeout(3100)
          await expect(menu).toHaveCount(0)
        } finally {
          release()
        }
        const trigger = page.getByTestId('suite-selector')
        await expect(trigger).toBeVisible()
        if (action === 'open') {
          await expect(menu).toBeVisible()
          await expect(page.getByTestId('suite-item-control')).toBeFocused()
          await page.waitForFunction(() => performance.getEntriesByName('e05:suite-menu-open').length > 0)
          const ms = await page.evaluate(() => {
            const opened = performance.getEntriesByName('e05:suite-menu-open').at(-1)!
            return opened.startTime + opened.duration - performance.getEntriesByName('product-press')[0].startTime
          })
          info.annotations.push({ type: 'press to menu animation frame including file wait', description: `${ms.toFixed(1)} ms` })
          await stop.click({ trial: true })
          await trigger.click()
          await expect(menu).toHaveCount(0)
        } else {
          await expect(trigger).toHaveAttribute('aria-expanded', 'false')
          await expect(menu).toHaveCount(0)
          if (action === 'elsewhere') await page.keyboard.press('Escape')
          await trigger.click()
          await expect(menu).toBeVisible()
        }
      })
    }
  })
}
