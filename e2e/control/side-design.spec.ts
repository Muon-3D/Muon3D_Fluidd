import { test, expect, ready, PRINTER } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { VITE_PORT } from '../ports'

test.use({ serviceWorkers: 'block' })

for (const grant of [true, false]) {
  test(`printer Design, framing granted: ${grant}`, async ({ page }, info) => {
    await usePrinter(page, PRESETS.idleHomed())
    const control = `http://localhost:${VITE_PORT}`
    await page.route('**/src/services/suite/design-link.ts*', async route => {
      const response = await route.fetch()
      await route.fulfill({ response, body: (await response.text()).replace(/return .*VITE_CONTROL_DESIGN_TAB.*/, 'return true') })
    })
    await page.route('**/slicer/embed.html*', route => route.fulfill({ contentType: 'text/html', body: '<meta name="muon3d-embed-hosts">' }))
    await page.route('https://design.muon3d.com/**', route => route.fulfill({
      headers: {
        'access-control-allow-origin': control,
        'access-control-expose-headers': 'Content-Security-Policy, X-Frame-Options',
        'content-security-policy': 'frame-ancestors ' + (grant ? control : "'none'")
      },
      contentType: 'text/html',
      body: `<script>parent.postMessage('muon3d-design-ready', '${control}')</script>`
    }))
    await page.goto(`${PRINTER}/jobs`)
    await ready(page)
    const phone = info.project.name === 'phone'
    // The rail's data-tid sits on the tooltip around the link: look at the link itself.
    const rail = (name: string) => page.locator('.app-rail').getByRole('link', { name: new RegExp(`^${name}`) })
    await expect(phone ? page.getByTestId('tab-slice') : rail('Slice')).toBeVisible()
    if (phone) await page.getByTestId('tab-more').click()
    const link = phone ? page.getByTestId('more-design') : rail('Design')
    if (!grant) {
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
      await expect(link).toHaveAttribute('href', /^https:\/\/design\.muon3d\.com\/(#|$)/)
      await expect(page.locator('iframe[title=Design]')).toHaveCount(0)
      return
    }
    await expect(link).toHaveAttribute('href', /\/design$/)
    await link.click()
    const frame = page.locator('iframe[title=Design]')
    await expect(frame).toBeVisible()
    await expect(phone ? page.locator('.app-tab-bar__tab--on[data-tid=tab-more]') : rail('Design').and(page.locator('[aria-current=page]'))).toBeVisible()
    expect(await frame.evaluate(el => (el as HTMLIFrameElement).referrerPolicy)).toBe('no-referrer')
    const stop = page.getByTestId('header-stop')
    await expect(stop).toBeVisible()
    expect(await stop.evaluate(el => {
      const b = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    })).toBe(true)
    expect((await frame.boundingBox())!.y).toBeGreaterThanOrEqual((await stop.boundingBox())!.y + (await stop.boundingBox())!.height)
  })
}
