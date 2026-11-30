// Desktop re-run: wait for the app shell, not just load.
import { chromium } from 'playwright'
import fs from 'node:fs'
const OUT = process.argv[2]; const P = '/boxwood-367a'
const routes = [['printers', '/'], ['overview', P + '/'], ['jobs', P + '/jobs'], ['control', P + '/control'], ['maintenance', P + '/maintenance'],
  ['tune', P + '/tune'], ['diagnostics', P + '/diagnostics'], ['history', P + '/history'], ['console', P + '/console'], ['system', P + '/system'],
  ['settings', P + '/settings'], ['configure', P + '/configure'], ['camera', P + '/camera'], ['preview', P + '/preview'], ['library', P + '/library'],
  ['slice', P + '/slice'], ['account', '/account'], ['sign-in', '/sign-in'], ['setup', '/setup'], ['link', '/link'], ['notfound', '/nope-nope']]
const b = await chromium.launch()
const log = []
for (const scheme of ['dark', 'light']) {
  const page = await (await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })).newPage()
  for (const [name, path] of routes) {
    try {
      await page.goto('http://localhost:8141' + path, { waitUntil: 'domcontentloaded', timeout: 120000 })
      await page.waitForSelector('.v-application', { timeout: 120000 })
      await page.waitForTimeout(5000)
      await page.screenshot({ path: `${OUT}/desktop-${scheme}-${name}.png` })
      log.push(`${scheme} ${name} ok`)
    } catch (e) { log.push(`${scheme} ${name} FAILED ${String(e).slice(0, 80)}`) }
    fs.writeFileSync(`${OUT}/desktop-rerun.log`, log.join('\n'))
  }
}
await b.close()
