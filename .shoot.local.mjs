// Captures Control pages at desktop and phone width, dark and light.
// Usage (from a Fluidd worktree, so 'playwright' resolves):
//   node shoot.mjs <baseUrl> <outDir> <prefix> name=/path[|js][~waitMs] ...
// The theme is switched through Settings > General (stored on the mock printer)
// and put back to Dark at the end.
import { chromium } from 'playwright'
import fs from 'node:fs'

const [base, out, prefix, ...jobs] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const exe = process.env.CHROME || ''
const browser = await chromium.launch({ executablePath: exe && fs.existsSync(exe) ? exe : undefined, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
const errors = []

async function ready (page) {
  await page.locator('.v-application').waitFor({ timeout: 60000 })
  await page.locator('#muon-loader').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
}

async function setTheme (page, mode) {
  await page.goto(`${base}/boxwood-367a/settings#general`)
  await ready(page)
  const radio = page.locator('[data-tid="setting-theme-mode"]').getByRole('radio', { name: mode })
  await radio.click({ timeout: 180000 })
  await page.waitForTimeout(600)
}

for (const theme of ['Dark', 'Light']) {
  for (const [size, viewport] of Object.entries(sizes)) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: theme.toLowerCase(), isMobile: size === 'phone', hasTouch: size === 'phone' })
    const page = await ctx.newPage()
    page.on('pageerror', e => errors.push(String(e)))
    await setTheme(page, theme)
    for (const job of jobs) {
      const eq = job.indexOf('=')
      const name = job.slice(0, eq)
      const [spec, wait = '2500'] = job.slice(eq + 1).split('~')
      const [path, js] = spec.split('|')
      await page.goto(`${base}${path.startsWith('/boxwood') || path.startsWith('/print') || path === '/' ? path : `/boxwood-367a${path}`}`)
      await ready(page)
      await page.waitForTimeout(+wait)
      if (js) { await page.evaluate(js).catch(e => errors.push(`${name}: ${e}`)); await page.waitForTimeout(700) }
      const file = `${out}/${prefix}-${name}-${size}-${theme.toLowerCase()}.png`
      await page.screenshot({ path: file })
      console.log('shot', file)
    }
    if (theme === 'Light' && size === 'phone') await setTheme(page, 'Dark')
    await ctx.close()
  }
}
console.log('page errors:', errors.length ? errors.slice(0, 5).join(' | ') : 'none')
await browser.close()
