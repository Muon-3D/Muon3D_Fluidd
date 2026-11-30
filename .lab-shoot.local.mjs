// Capture lab pages for checking. Usage: node .lab-shoot.local.mjs <outDir> <name>=<url>[@selector][~waitMs] ...
import { chromium } from 'playwright'
const [out, ...jobs] = process.argv.slice(2)
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: 1 })
const page = await ctx.newPage()
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push(String(e)))
for (const job of jobs) {
  const [name, rest] = [job.slice(0, job.indexOf('=')), job.slice(job.indexOf('=') + 1)]
  const [urlSel, wait = '5000'] = rest.split('~')
  const [url, sel] = urlSel.split('@')
  await page.goto(url, { waitUntil: 'load', timeout: 60000 })
  await page.waitForTimeout(+wait)
  if (sel) await page.locator(sel).first().screenshot({ path: `${out}/${name}.png` })
  else await page.screenshot({ path: `${out}/${name}.png`, fullPage: true })
  console.log(name, 'ok')
}
console.log('errors:', errors.length ? errors.join(' | ') : 'none')
await b.close()
