// Records every printer name Control shows while a page loads (KAN-2257, B).
// Usage: node .names.local.mjs <baseUrl> <path> [ms]
import { chromium } from 'playwright'

const [base, path, ms = '15000'] = process.argv.slice(2)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.addInitScript(() => {
  const seen = []
  const t0 = performance.now()
  const sel = '.printer-switch__name, .app-page-title, .connecting-screen h1, .connecting-screen h2, [data-tid="printer-name"], .printer-tile__name, .tile-name, title'
  const look = () => {
    const texts = [document.title, ...Array.from(document.querySelectorAll(sel)).map(e => (e.textContent || '').trim())]
    for (const t of texts) {
      if (t && !seen.some(s => s.text === t)) seen.push({ at: Math.round(performance.now() - t0), text: t.slice(0, 80) })
    }
  }
  new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true })
  window.__names = seen
})
await page.goto(`${base}${path}`)
await page.waitForTimeout(+ms)
console.log(JSON.stringify(await page.evaluate(() => window.__names), null, 1))
await browser.close()
