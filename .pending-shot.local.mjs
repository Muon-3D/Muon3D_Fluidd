// Captures the top bar while a slow printer hasn't answered yet, then once it has.
// node .pending-shot.local.mjs <base> <outDir> <prefix>
import { chromium } from 'playwright'
import fs from 'node:fs'
const [base, out, prefix] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const printer = /\/\/(localhost|127\.0\.0\.1):7152\//
for (const theme of ['dark', 'light']) {
  for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
    const page = await browser.newPage({ viewport, colorScheme: theme })
    await page.addInitScript(t => { try { localStorage.setItem('muon3d.theme', t) } catch {} }, theme)
    await page.route('**/config.json', async route => {
      const r = await route.fetch(); const c = await r.json()
      c.blacklist = [...(c.blacklist ?? []), 'localhost', '127.0.0.1']; c.endpoints = ['http://localhost:7152']
      await route.fulfill({ response: r, json: c })
    })
    const until = Date.now() + 12000
    const hold = async () => { const ms = until - Date.now(); if (ms > 0) await new Promise(resolve => setTimeout(resolve, ms)) }
    await page.route(printer, async route => { await hold(); await route.fallback() })
    await page.routeWebSocket(printer, async ws => { await hold(); ws.connectToServer() })
    await page.goto(`${base}/boxwood-367a/`, { waitUntil: 'commit' })
    await page.locator('.printer-switch:visible').first().waitFor({ timeout: 300000 })
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${prefix}-connecting-${size}-${theme}.png` })
    await page.waitForTimeout(Math.max(0, until - Date.now()) + 6000)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${out}/${prefix}-ready-${size}-${theme}.png` })
    console.log('shot', prefix, size, theme)
    await page.close()
  }
}
await browser.close()
