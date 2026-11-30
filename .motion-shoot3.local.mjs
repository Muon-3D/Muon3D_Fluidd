import { chromium } from 'playwright'
const OUT = process.argv[2]; const P = '/boxwood-367a'
const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
for (const [name, path] of [['printers', '/'], ['overview', P + '/'], ['jobs', P + '/jobs']]) {
  await page.goto('http://localhost:8141' + path, { waitUntil: 'domcontentloaded', timeout: 90000 })
  for (const [tag, ms] of [['0early', 350], ['0b', 700], ['0c', 1200], ['1settled', 4000]]) { await page.waitForTimeout(ms); await page.screenshot({ path: `${OUT}/desktop-${name}-${tag}.png` }) }
  console.log(name, 'ok')
}
await b.close()
