const { chromium } = require('@playwright/test')
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  for (const path of ['library?view=discover', 'jobs', 'control']) {
    const t = Date.now()
    try {
      await page.goto(`http://localhost:8530/boxwood-367a/${path}`, { timeout: 900000 })
      await page.locator('#muon-loader').waitFor({ state: 'detached', timeout: 900000 })
    } catch (e) { console.log('warm fail', path, String(e).slice(0, 120)) }
    console.log(path, Math.round((Date.now() - t) / 1000), 's')
  }
  await browser.close()
})()
