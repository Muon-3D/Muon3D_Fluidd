/**
 * Jack, 7 Dec (I-857, stepped down in I-862): Control's dark look uses three
 * greys: #141414 for the page, #1A1A1A and #2A2A2A for the two levels above it
 * (stepped down one notch from the earlier #191919 / #1F1F1F / #303030). They
 * are theme tokens, so every page follows. Text must stay readable on each grey.
 * The report gets pictures of Overview and Console with the new greys, and
 * with the previous 7 Dec greys put back, for a before-and-after.
 */
import type { Page, TestInfo } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const NEW = { '--m3d-bg': '#141414', '--m3d-surface': '#1a1a1a', '--m3d-surface-2': '#2a2a2a', '--m3d-raised': '#2a2a2a' }
const OLD = { '--m3d-bg': '#191919', '--m3d-surface': '#1f1f1f', '--m3d-surface-2': '#303030', '--m3d-raised': '#303030', '--m3d-sidebar': 'rgb(31 31 31 / 78%)' }

// Read where the dark theme declares them: the themed container, not <html>.
const token = (page: Page, name: string) => page.locator('.v-application.theme--dark').first().evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim().toLowerCase(), name)
const pageBackground = (page: Page) => page.locator('.v-application').first().evaluate(el => getComputedStyle(el).backgroundColor)

/** WCAG contrast of two colours the browser can parse. */
const contrast = (page: Page, fg: string, bg: string) => page.evaluate(([a, b]) => {
  const lum = (c: string) => {
    const el = document.createElement('i'); el.style.color = c; document.body.appendChild(el)
    const [r, g, bl] = getComputedStyle(el).color.match(/[\d.]+/g)!.map(Number); el.remove()
    const ch = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(bl)
  }
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}, [fg, bg])

async function shoot (page: Page, info: TestInfo, name: string) {
  await info.attach(`${name}-after.png`, { body: await page.screenshot(), contentType: 'image/png' })
  // The tokens are declared on .v-application.theme--dark too, so the old values go there as well.
  const css = `html, html[data-m3d-style] .v-application.theme--dark, .v-application.theme--dark { ${Object.entries(OLD).map(([k, v]) => `${k}: ${v} !important;`).join(' ')} }`
  const tag = await page.addStyleTag({ content: css })
  await expect.poll(() => pageBackground(page)).toBe('rgb(25, 25, 25)')
  await info.attach(`${name}-before.png`, { body: await page.screenshot(), contentType: 'image/png' })
  await tag.evaluate(el => el.remove())
  await expect.poll(() => pageBackground(page)).toBe('rgb(20, 20, 20)')
}

for (const [name, path] of [['overview', '/'], ['console', '/console']] as const) {
  test(`${name}: the dark theme uses Jack's three greys, and text reads on each`, async ({ page, open }, info) => {
    await usePrinter(page, PRESETS.idleHomed())
    await open(path)
    await expect(page.locator('.v-application.theme--dark')).toBeVisible()
    for (const [k, v] of Object.entries(NEW)) expect(await token(page, k), k).toBe(v)
    // The page itself is the darkest grey.
    await expect.poll(() => pageBackground(page)).toBe('rgb(20, 20, 20)')
    const text = await token(page, '--m3d-text')
    const muted = await token(page, '--m3d-text-muted')
    for (const grey of ['#141414', '#1a1a1a', '#2a2a2a']) {
      expect(await contrast(page, text, grey), `text on ${grey}`).toBeGreaterThanOrEqual(7)
      expect(await contrast(page, muted, grey), `muted text on ${grey}`).toBeGreaterThanOrEqual(4.5)
    }
    await shoot(page, info, `${name}-${info.project.name}`)
  })
}
