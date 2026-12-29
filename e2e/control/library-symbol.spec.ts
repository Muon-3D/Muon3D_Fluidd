/**
 * KAN-14887: the way to your library, left of the account circle. It never takes room from the emergency stop, the
 * printer switcher or the search, and where a phone has no room for it, it is in the account menu only.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { OPEN_PRINTER, useNearbyPrinters } from '../fakes/blePair'
import { PRESETS, usePrinter } from './printer'

test.use({ signedIn: true, serviceWorkers: 'block' })

const WIDTHS = [320, 360, 390, 430, 599, 600, 700, 768, 800, 1023, 1024, 1199, 1200, 1280, 1440]
const LONG = 'Workshop Muon3D M1 on the long bench by the window, number two'

/** What the bar holds, as drawn now: with the link taken out of the layout when `without`, else as Control left it. */
function measure (page: Page, without: boolean) {
  return page.evaluate(async without => {
    const link = document.querySelector<HTMLElement>('.app-header [data-tid="header-my-library"]')!
    const chosen = link.style.display
    if (without) link.style.display = 'none'
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const find = (selector: string) => [...document.querySelectorAll<HTMLElement>(`.app-header ${selector}`)].find(el => el.getBoundingClientRect().width > 0)
    const box = (el?: HTMLElement) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      const hit = el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), inside: r.left >= 0 && r.right <= document.documentElement.clientWidth, hit }
    }
    const room = (el?: HTMLElement) => el ? { width: Math.round(el.getBoundingClientRect().width), cut: el.scrollWidth - el.clientWidth } : null
    const seen = {
      link: box(find('[data-tid="header-my-library"]')),
      account: box(find('[data-tid="account"]')),
      stop: box(find('[data-tid="header-stop"], [data-stop-menu]')),
      switcher: room(find('.printer-switch__name')),
      search: room(find('[data-tid="command-bar-open"]')),
      product: room(find('.suite__product'))
    }
    link.style.display = chosen
    return seen
  }, without)
}

for (const [path, name] of [['printers', LONG], ['/', LONG], ['/wifi', LONG], ['/', 'M1'], ['/wifi', 'M1']]) {
  test(`your library beside the account circle on ${path}, printer "${name.slice(0, 8)}"`, async ({ page, open, isMobile }, info) => {
    test.skip(isMobile, 'the widths are set here')
    if (path === 'printers') await useNearbyPrinters(page, OPEN_PRINTER)
    else await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.setViewportSize({ width: 1280, height: 800 })
    if (path === 'printers') await page.goto('/')
    else await open(path)
    await ready(page)
    await page.evaluate(async name => {
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      ;(store.state as any).config.uiSettings.general.instanceName = name
    }, name)
    const seen: Record<number, unknown> = {}
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      await expect(page.locator('.app-header.app-header--phone')).toHaveCount(width < 600 ? 1 : 0)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(400)
      // A phone's printer page has no account button, and no library link beside it.
      if (!await page.locator('.app-header [data-tid="header-my-library"]').count()) {
        expect.soft(width, 'the link is missing only where there is no account button').toBeLessThan(600)
        continue
      }
      const without = await measure(page, true)
      const with_ = await measure(page, false)
      seen[width] = { without, with: with_ }
      const at = `${path} at ${width} px: ${JSON.stringify(seen[width])}`
      if (with_.stop) expect.soft(with_.stop, at).toMatchObject({ width: without.stop!.width, inside: true, hit: true })
      expect.soft(with_.switcher?.width, at).toBe(without.switcher?.width)
      expect.soft(with_.search, at).toEqual(without.search)
      expect.soft(with_.product, at).toEqual(without.product)
      if (!with_.link) continue
      expect.soft(with_.link, at).toMatchObject({ inside: true, hit: true })
      expect.soft(with_.account, at).toMatchObject({ inside: true, hit: true })
      expect.soft(with_.link.right, at).toBeLessThanOrEqual(with_.account!.left)
      if (with_.stop) expect.soft(with_.account!.right, at).toBeLessThanOrEqual(with_.stop.left)
    }
    // With room to spare it is there: the printers page at every width, a short name's page from a computer's widths.
    if (path === 'printers') expect.soft(WIDTHS.filter(w => !(seen[w] as any)?.with.link)).toEqual([])
    else if (name === 'M1') expect.soft((seen[1440] as any).with.link).not.toBeNull()
    console.log(path, name.slice(0, 8), JSON.stringify(seen))
    await info.attach('widths', { body: JSON.stringify(seen), contentType: 'application/json' })
  })
}
