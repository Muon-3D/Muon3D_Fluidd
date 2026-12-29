/**
 * KAN-13215: Emergency stop is wholly on the screen, with nothing over it, as any printer's menu opens: whatever the
 * window's size, the printer's place in the list and how far the page is scrolled. It stands still from the first frame
 * it is drawn, also while the list changes, and every menu must be reached clear of every printer's three dots.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { NEARBY, threeNearby } from './three-nearby'
import { inspectMenu, type CoveredDots } from './menu-layout'
import { intoView } from './cards-still'

test.use({ serviceWorkers: 'block', signedIn: true })

const SIZES = [[568, 320], [320, 568], [390, 844], [768, 1024], [1440, 900]] as const
const DOTS = '.printer-more'
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })

/** The page's own printer, three nearby and six of the account's, some offline and some only shared: menus of every length. */
async function everyMenu (page: Page, account: { printers: unknown[] }, view: string) {
  account.printers = ['Alder', 'Elm', 'Hazel', 'Linden', 'Oak', 'Rowan'].map((name, i) =>
    ({ id: `${i + 1}`.repeat(8), name: `${name} M1`, online: i % 2 === 0, model: 'M1', state: 'idle', role: i % 3 === 2 ? 'viewer' : 'owner' }))
  await page.route('**/v1/printers/*/access', route => route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, json: {} }))
  return (await threeNearby(page, view)).printer
}

/** Every three dots a person can press now: wholly in the window, with nothing over them. */
const pressable = (page: Page) => page.evaluate(dots => [...document.querySelectorAll(dots)].flatMap((el, index) => {
  const r = el.getBoundingClientRect()
  const x = r.x + r.width / 2
  const y = r.y + r.height / 2
  if (!r.width || r.top < 0 || r.bottom > window.innerHeight || !el.contains(document.elementFromPoint(x, y))) return []
  return [{ index, x, y, name: el.getAttribute('aria-label') ?? '' }]
}), DOTS)

/**
 * Presses these three dots once, where they are now: the last menu is gone, and their place has been the same for 200 ms.
 * The page moves by itself, too, as a printer reports in or a line above the list comes or goes: a place taken before the
 * last menu was opened may be beside the dots by now. Returns which dots of the page they are.
 */
async function pressDots (page: Page, name: string, touch: boolean, where: string) {
  const target = page.locator(`${DOTS}[aria-label="${name}"]:visible`).first()
  const still = () => target.evaluate(async (el, all) => {
    const place = () => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join() }
    const closing = () => [...document.querySelectorAll('.v-menu__content')].some(menu => menu.getBoundingClientRect().width > 0)
    const end = performance.now() + 15_000
    let since = performance.now()
    for (let last = place(); performance.now() - since < 200;) {
      if (performance.now() > end) throw new Error('the three dots do not stand still')
      await new Promise(resolve => requestAnimationFrame(resolve))
      if (!closing() && el.isConnected && place() === last) continue
      since = performance.now()
      last = place()
    }
    const r = el.getBoundingClientRect()
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2]
    const w = window as any
    w.__landed = ''
    window.addEventListener('click', event => {
      const on = event.target as Element
      w.__landed = el.contains(on) ? 'on the dots' : `beside them, on ${on.tagName}.${on.getAttribute('class')?.split(' ')[0]}`
    }, { capture: true, once: true })
    const free = r.top >= 0 && r.bottom <= window.innerHeight && el.contains(document.elementFromPoint(x, y))
    return { x, y, free, index: [...document.querySelectorAll(all)].indexOf(el) }
  }, DOTS)
  let at = await still()
  if (!at.free) {
    // The page has moved them out of the window since they were counted.
    await intoView(target)
    at = await still()
  }
  if (touch) await page.touchscreen.tap(at.x, at.y)
  else await page.mouse.click(at.x, at.y)
  await expect.poll(() => page.evaluate(() => (window as any).__landed), { message: `${where}: the press` }).toBe('on the dots')
  return at.index
}

/** From now on, where the stop is in every frame it is drawn. */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as any
  const seen: string[] = w.__seen = []
  const mine = w.__watch = (w.__watch ?? 0) + 1
  const look = () => {
    if (w.__watch !== mine) return
    const stop = [...document.querySelectorAll('.menuable__content__active [data-action="estop"]')].map(el => el.getBoundingClientRect()).find(r => r.width > 0)
    if (stop) seen.push([stop.x, stop.y, stop.width, stop.height].map(Math.round).join())
    requestAnimationFrame(look)
  }
  look()
})

const wrong = async (page: Page, index: number) => (await entry(page).evaluate(inspectMenu, { dots: DOTS, index })).said

/** One press on the picture outside the menu, then one at the original point. No scrolling or retrying either press. */
async function switchPrinter (page: Page, touch: boolean, target: CoveredDots) {
  const press = (x: number) => touch ? page.touchscreen.tap(x, target.y) : page.mouse.click(x, target.y)
  const dots = page.locator(DOTS).nth(target.index)
  const outside = await dots.evaluate((el, y) => {
    const stage = el.closest('.now')!.querySelector('.now__stage')!
    const r = stage.getBoundingClientRect()
    const x = r.x + r.width / 2
    if (!stage.contains(document.elementFromPoint(x, y))) throw new Error('No clear press on the picture')
    return x
  }, target.y)
  await press(outside)
  await expect(entry(page)).toHaveCount(0)
  await expect(page.locator('.v-menu__content:visible')).toHaveCount(0)
  await expect(dots).toHaveAccessibleName(target.name)
  expect(await dots.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), target)).toBe(true)
  await watch(page)
  await press(target.x)
  await expect(dots).toHaveAttribute('aria-expanded', 'true')
  await expect(entry(page)).toHaveAccessibleName(target.name.replace(/^Printing options for /, 'Emergency stop, '))
  await page.waitForTimeout(520)
  expect(await wrong(page, target.index), target.name).toEqual([])
}

/** The window's sizes with a browser's bars taken off a phone's, turned, and computers', one of them low. */
const WITH_NOTICES = [[390, 664], [375, 553], [844, 340], [390, 844], [320, 568], [1280, 420], [1440, 900]] as const

/** Every message there is at once: another printer's stop that failed, a long warning, and the page's own printer gone. */
async function notices (page: Page, printer: { offline: () => Promise<void> }) {
  await printer.offline()
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ ['', 'src', ...path.split('/')].join('/'))
    const { sendStop } = await load('services/control/emergency-stop.ts')
    sendStop({ id: 'f0'.repeat(32), apiUrl: 'http://192.0.2.9', name: 'Willow M1', store: null, moved: true })
    const { EventBus } = await load('eventBus.ts')
    EventBus.$emit('The file could not be read. Try again, or choose another one from this computer.', { type: 'warning', timeout: 0 })
  })
  await expect(page.getByTestId('stop-notice')).toContainText('Willow M1', { timeout: 10_000 })
  await expect(page.getByTestId('stop-notice')).toHaveClass(/stop-notice--failed/, { timeout: 10_000 })
  await expect(page.locator('.m3-toast').first()).toBeVisible()
}

for (const view of ['cards', 'list']) {
  for (const [width, height] of WITH_NOTICES) {
    test(`${view} at ${width}x${height}, with every message up: each printer's dots can be reached, and its stop has nothing over it`, async ({ page, account, hasTouch }) => {
      test.setTimeout(150_000)
      const printer = await everyMenu(page, account, view)
      await page.setViewportSize({ width, height })
      await notices(page, printer)
      const off: string[] = []
      const all = await page.locator(DOTS).count()
      const reached = new Set<number>()
      for (let at = 0; reached.size < all && at <= 60; at++) {
        const scroll = () => page.evaluate(at => {
          const end = document.documentElement.scrollHeight - window.innerHeight
          window.scrollTo({ top: Math.min(at * window.innerHeight / 5, end), behavior: 'instant' as ScrollBehavior })
          return at * window.innerHeight / 5 >= end
        }, at)
        const end = await scroll()
        for (const dots of await pressable(page)) {
          if (reached.has(dots.index)) continue
          await scroll()
          await watch(page)
          const index = await pressDots(page, dots.name, hasTouch, dots.name)
          await expect(entry(page), dots.name).toBeVisible()
          await page.waitForTimeout(520)
          await expect(entry(page)).toHaveAccessibleName(dots.name.replace(/^(More actions|Options|Printing options) for /, 'Emergency stop, '))
          const { said, covered } = await entry(page).evaluate(inspectMenu, { dots: DOTS, index, switching: true })
          for (const what of said) off.push(`${dots.name}: ${what}`)
          if (covered.length) {
            expect(covered).toHaveLength(1)
            await switchPrinter(page, hasTouch, covered[0])
            // Still require the original menu clear of ALL dots further down the page.
          } else reached.add(dots.index)
          await page.keyboard.press('Escape')
          await expect(entry(page)).toHaveCount(0)
        }
        if (end) break
      }
      if (reached.size < all) off.push(`${all - reached.size} of ${all} printers' dots can't be reached`)
      await expect(page.getByTestId('stop-notice'), 'the notice is still up').toBeVisible()
      expect(off).toEqual([])
    })
  }

  test(`${view} at 390x664, one printer's failed stop still said: the next printer's stop reaches it`, async ({ page, hasTouch }) => {
    const { printer, sent } = await threeNearby(page, view)
    await notices(page, printer)
    await page.setViewportSize({ width: 390, height: 664 })
    await page.waitForTimeout(500)
    const name = new RegExp(`^(More actions for|Options for) ${NEARBY[1].name}$`)
    const dots = page.getByRole('button', { name }).first()
    // As low as a person has it who has just read the notice.
    await dots.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight * 0.55))
    await dots.click()
    await expect(entry(page)).toBeVisible()
    const box = (await entry(page).boundingBox())!
    if (hasTouch) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(() => [...new Set(sent)]).toEqual([NEARBY[1].at])
    await expect(page.getByTestId('stop-notice')).toContainText(`${NEARBY[1].name} stopped.`)
  })

  test(`${view}: as every printer's menu opens, at every size and wherever the page is`, async ({ page, account, hasTouch }) => {
    test.setTimeout(420_000)
    await everyMenu(page, account, view)
    const off: string[] = []
    const looked: Record<string, number> = {}
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(500)
      // The fourth has a printer's three dots in the middle of the window. In a low one the other three may have none, as the
      // page's length decides what they show.
      for (const [where, part] of [['top', 0], ['middle', 0.5], ['end', 1], ['at a printer', null]] as const) {
        const scroll = () => page.evaluate(([part, all]) => {
          const behavior = 'instant' as ScrollBehavior
          if (part !== null) return window.scrollTo({ top: (document.documentElement.scrollHeight - window.innerHeight) * part, behavior })
          const dots = [...document.querySelectorAll(all)].filter(el => el.getClientRects().length)
          dots[dots.length >> 1].scrollIntoView({ block: 'center', behavior })
        }, [part, DOTS] as const)
        await scroll()
        for (const dots of await pressable(page)) {
          // Opening a card's menu may scroll the page: each one is pressed from the same place.
          await scroll()
          await watch(page)
          const index = await pressDots(page, dots.name, hasTouch, `${dots.name} at ${width}x${height}, ${where}`)
          await expect(entry(page), `${dots.name} at ${width}x${height}, ${where}`).toBeVisible()
          await page.waitForTimeout(520)
          for (const what of await wrong(page, index)) off.push(`${width}x${height} ${where}, ${dots.name}: ${what}`)
          looked[`${width}x${height}`] = (looked[`${width}x${height}`] ?? 0) + 1
          await page.keyboard.press('Escape')
          await expect(entry(page)).toHaveCount(0)
        }
      }
    }
    expect(off, `of ${JSON.stringify(looked)}`).toEqual([])
    expect(Object.keys(looked), 'menus were opened at every size').toHaveLength(SIZES.length)
  })

  test(`${view}: one menu after the other leaves the page as it was, and another width closes the menu`, async ({ page, account }) => {
    await everyMenu(page, account, view)
    await page.setViewportSize({ width: 700, height: 900 })
    await page.waitForTimeout(500)
    const [first, second] = (await pressable(page)).slice(0, 2)
    await page.mouse.click(first.x, first.y)
    await expect(entry(page)).toBeVisible()
    await page.waitForTimeout(300)
    await page.mouse.click(second.x, second.y)
    await expect(entry(page)).toHaveCount(1)
    await expect(entry(page)).toHaveAccessibleName(new RegExp(second.name.replace(/^(More actions|Options) for /, '')))
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.documentElement.style.overflowAnchor), 'held for the one that is open').toBe('none')
    await page.setViewportSize({ width: 900, height: 700 })
    await expect(entry(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => [document.documentElement.style.minHeight, document.documentElement.style.overflowAnchor])).toEqual(['', ''])
  })

  for (const [width, height] of SIZES) {
    test(`${view} at ${width}x${height}: it stays there while the rows move and the list is read again`, async ({ page, account }) => {
      await everyMenu(page, account, view)
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(500)
      const name = new RegExp(`^(More actions for|Options for) ${NEARBY[0].name}$`)
      const dots = page.getByRole('button', { name }).first()
      await intoView(dots)
      const index = await dots.evaluate((el, all) => [...document.querySelectorAll(all)].indexOf(el), DOTS)
      await watch(page)
      await dots.click()
      await expect(entry(page)).toBeVisible()
      await page.waitForTimeout(300)
      await page.evaluate(async () => {
        const load = (name: string) => import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', name].join('/'))
        const { discoveryState, refreshCloudNearby } = await load('discovery.ts')
        discoveryState.found = [...discoveryState.found].reverse()
        discoveryState.cloud = [...discoveryState.cloud].reverse()
        await new Promise(resolve => setTimeout(resolve, 200))
        const { cloudState } = await load('state.ts')
        cloudState.printers = cloudState.printers.slice(1)
        await refreshCloudNearby()
      })
      await page.waitForTimeout(500)
      await expect(entry(page)).toHaveAccessibleName(new RegExp(NEARBY[0].name))
      expect((await wrong(page, index)).filter(what => !what.startsWith('over '))).toEqual([])
    })
  }
}
