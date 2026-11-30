// Captures the boot loader held at 60 %: node .loader-shot.local.mjs <base> <outDir> <prefix>
import { chromium } from 'playwright'
import fs from 'node:fs'
const [base, out, prefix] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
for (const theme of ['dark', 'light']) {
  for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
    const page = await browser.newPage({ viewport })
    await page.addInitScript(t => { try { localStorage.setItem('muon3d.theme', t) } catch {} }, theme)
    await page.route(/\/src\/main\.ts/, () => {})
    await page.goto(`${base}/boxwood-367a/`, { waitUntil: 'commit' })
    await page.locator('#muon-loader').waitFor()
    await page.evaluate(() => document.documentElement.classList.add('muon-font'))
    await page.locator('#muon-loader').evaluate(el => el.style.setProperty('--muon-loader-progress', '0.6'))
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${out}/${prefix}-loader-${size}-${theme}.png` })
    console.log('shot', prefix, size, theme)
    await page.close()
  }
}
await browser.close()
