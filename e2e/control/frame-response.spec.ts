import { test, expect, PRINTER, ready } from '../fixtures'
import { VITE_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'
import { headerStop, stopOnTop } from './stop-press'

// Run with playwright.frame.config.ts. Keep the two documents same-site,
// on separate origins. Only Control and the mock printer handle the press.
test.use({ serviceWorkers: 'block' })
for (const tool of ['design', 'slice']) {
  test(`${tool} frame and header response`, async ({ page }, info) => {
    test.skip(!['chromium', 'firefox', 'webkit'].includes(info.project.name), 'Use the three-engine frame config')
    const printer = await usePrinter(page, PRESETS.idleHomed())
    const control = `http://localhost:${VITE_PORT}`
    const child = `http://localhost:${VITE_PORT + 1}`
    await page.route('**/src/services/suite/design-link.ts*', async route => {
      const response = await route.fetch()
      const body = (await response.text()).replace(/return .*VITE_CONTROL_DESIGN_TAB.*/, 'return true')
        .replace('https://design.muon3d.com/', child + '/')
      await route.fulfill({ response, body })
    })
    await page.route('**/src/services/slicer-bridge/slicerUrl.ts*', async route => {
      const response = await route.fetch()
      const body = (await response.text()).replaceAll('/slicer/embed.html', child + '/embed.html')
      await route.fulfill({ response, body })
    })
    await page.route(child + '/**', route => route.fulfill({
      contentType: 'text/html',
      headers: {
        'Origin-Agent-Cluster': '?1',
        'Access-Control-Allow-Origin': control,
        'Access-Control-Expose-Headers': 'Content-Security-Policy, X-Frame-Options',
        'Content-Security-Policy': 'frame-ancestors ' + control
      },
      body: `<!doctype html><meta name="muon3d-embed-hosts" content="${control}">
      <button disabled>Frame</button>
      <script>
        addEventListener('message', event => {
          if (event.source === parent && event.origin === '${control}' && event.data === 'muon3d-key-listening')
            document.querySelector('button').disabled = false
        })
        if (location.pathname === '/') parent.postMessage('muon3d-design-ready', '${control}')
      </script>`
    }))
    await page.goto(`${PRINTER}/jobs`)
    await ready(page)
    await page.getByTestId('rail-' + tool).click()
    const button = page.frameLocator(tool === 'design' ? 'iframe[title=Design]' : '.slice-view__frame').locator('button')
    await expect(button).toBeEnabled()
    await button.focus()
    await expect(headerStop(page)).toBeVisible()
    await expect.poll(() => stopOnTop(page)).toBe(true)
    const box = (await headerStop(page).boundingBox())!
    const calls = () => printer.calls.filter(c => c.method === 'printer.emergency_stop').length
    const before = calls()
    // Take coordinates and focus before the busy interval. A locator click
    // or a page evaluation during it could move the start of the measurement.
    const started = page.waitForEvent('console', msg => msg.text().startsWith('frame-start '))
    const busy = button.evaluate(() => {
      const start = performance.now()
      console.log('frame-start ' + Date.now())
      while (performance.now() - start < 10_000) { /* model work */ }
      return performance.now() - start
    })
    const start = Number((await started).text().split(' ')[1])
    const pressed = Date.now()
    const click = page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    while (calls() === before && Date.now() - pressed < 12_000) await new Promise(resolve => setTimeout(resolve, 5))
    const elapsed = Date.now() - pressed
    console.log(info.project.name, tool, 'press to printer request (ms)', elapsed)
    await click
    expect(await busy).toBeGreaterThanOrEqual(10_000)
    expect(pressed - start, 'press near the start of work').toBeLessThan(500)
    expect(calls()).toBeGreaterThan(before)
    expect(elapsed).toBeLessThanOrEqual(500)
  })
}
