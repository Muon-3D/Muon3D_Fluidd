import { expect, ready, test } from './screens'
import { HOTSPOT, NewPrinter, servedByNewPrinter, SETUP } from '../control/new-printer-fake'

test.use({ signedIn: false, serviceWorkers: 'block' })
for (const path of ['/setup', '/printers/new/8a7f']) {
  for (const mode of ['light', 'dark']) {
    test(`the complete movement warning fits in ${mode} on ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 480 })
      await page.addInitScript(mode => {
        localStorage.setItem('muon3d.appearance', JSON.stringify({ mode }))
        localStorage.setItem('muon3d.theme', mode)
      }, mode)
      const printer = new NewPrinter()
      printer.ask({ who: 'phone', method: 'POST', path: SETUP + '/language', args: { code: 'en', rev: 1 } })
      printer.press()
      Object.assign(printer.doc, { cursor: 'ready', op: { kind: 'ready_item', item: 'self_test', id: 'op_1', started: 1, phase: 'running', progress: null } })
      await servedByNewPrinter(page, printer)
      await page.goto(HOTSPOT + path)
      await ready(page)
      const notice = page.getByTestId('setup-moving')
      const button = page.getByTestId('setup-moving-open')
      await expect(notice).toContainText('To stop it')
      await page.keyboard.press('Escape')
      await expect(notice).toBeVisible()
      for (const scale of [100, 150, 200]) {
        await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, scale)
        await expect(notice).toBeInViewport({ ratio: 1 })
        await expect(button).toBeInViewport({ ratio: 1 })
        expect(await notice.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true)
        const contrast = await button.evaluate(el => {
          const luminance = (rgb: string) => (rgb.match(/\d+/g) || []).slice(0, 3).reduce((sum, channel, index) => {
            const c = Number(channel) / 255
            return sum + [0.2126, 0.7152, 0.0722][index] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
          }, 0)
          const style = getComputedStyle(el)
          const a = luminance(style.color)
          const b = luminance(style.backgroundColor === 'rgba(0, 0, 0, 0)' ? getComputedStyle(el.parentElement!).backgroundColor : style.backgroundColor)
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
        })
        expect(contrast).toBeGreaterThanOrEqual(4.5)
      }
      for (const [width, height] of [[844, 390], [667, 375], [568, 320], [844, 230], [900, 320]]) {
        await page.setViewportSize({ width, height })
        const stop = notice.locator('p span')
        await expect(stop).toContainText('To stop it')
        await expect(stop).toBeInViewport({ ratio: 1 })
        await expect(notice).toBeInViewport({ ratio: 1 })
        await expect(button).toBeInViewport({ ratio: 1 })
        await expect(notice.locator('p')).toHaveText(/^The printer may move and heat up now. To stop it/)
        expect(await stop.evaluate(el => {
          const first = document.createRange()
          first.selectNodeContents(el.parentElement!.firstChild!)
          const a = first.getClientRects()[0]
          const b = el.getClientRects()[0]
          return a.top < b.top || (a.top === b.top && a.left < b.left)
        })).toBe(true)
      }
      await page.setViewportSize({ width: 320, height: 320 })
      expect(await notice.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(160)
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeInViewport({ ratio: 1 })
    })
  }
}
