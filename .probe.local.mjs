// One-off probe: node .probe.local.mjs <url> "<js expression>" [waitMs]
import { chromium } from 'playwright'
const [url, js, wait = '8000'] = process.argv.slice(2)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.route('**/config.json', async route => {
  const r = await route.fetch(); const c = await r.json()
  c.blacklist = [...(c.blacklist ?? []), 'localhost', '127.0.0.1']; c.endpoints = ['http://localhost:7155']
  await route.fulfill({ response: r, json: c })
})
const t0 = Date.now()
await page.goto(url, { waitUntil: 'commit', timeout: 300000 })
await page.locator('.v-application').waitFor({ timeout: 400000 })
await page.locator('#muon-loader').waitFor({ state: 'detached', timeout: 120000 }).catch(() => {})
console.log('ready after', Date.now() - t0, 'ms')
await page.waitForTimeout(+wait)
console.log(JSON.stringify(await page.evaluate(js), null, 1))
await browser.close()
