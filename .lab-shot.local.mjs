// Local only (untracked): captures design-lab states for comparison.
// Usage: node .lab-shot.local.mjs <outDir> name=<url> ...
import { chromium } from 'playwright'
import fs from 'node:fs'

const [out, ...jobs] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
for (const scheme of ['dark', 'light']) {
  for (const [size, viewport] of Object.entries(sizes)) {
    const page = await browser.newPage({ viewport, colorScheme: scheme })
    for (const job of jobs) {
      const [name, url] = job.split(/=(.*)/s)
      await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 })
      await page.waitForTimeout(1500)
      const file = `${out}/lab-${name}-${size}-${scheme}.png`
      await page.screenshot({ path: file, fullPage: false })
      console.log('shot', file)
    }
    await page.close()
  }
}
await browser.close()
