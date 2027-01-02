/**
 * KAN-12783: STOP is wholly on the screen and takes a press at every width, also with the save and power buttons in the
 * bar, and with the print check open. From 600 px Control draws the computer's top bar, which did not fit.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { answerConsole } from '../fakes/console'
import { fakeCommunity } from '../fakes/models'
import { VITE_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const WIDTHS = [320, 360, 568, 600, 640, 667, 700, 736, 768, 800, 960, 1024, 1200, 1280]

/** A change to save and a power switch, so the bar carries every button it can. */
async function crowdTheBar (page: Page, report: (next: Record<string, unknown>) => void) {
  report({ configfile: { save_config_pending: true, save_config_pending_items: { extruder: { z_offset: '1' } } } })
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const state = store.state as any
    state.power.devices = [{ device: 'plug', status: 'on', type: 'gpio', locked_while_printing: false }]
    state.config.uiSettings.general.topNavPowerToggle = 'plug'
    state.config.uiSettings.general.showSaveConfigAndRestart = true
  })
}

/** The bar's other controls that lie under STOP, by name. */
function underStop (page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const stop = document.querySelector('[data-tid="header-stop"], [data-stop-menu]')!.getBoundingClientRect()
    return [...document.querySelectorAll<HTMLElement>('.app-header button, .app-header a')].filter(el => {
      const r = el.getBoundingClientRect()
      return el.dataset.tid !== 'header-stop' && el.dataset.stopMenu === undefined && r.width > 0 && r.right > stop.left && r.left < stop.right
    }).map(el => el.dataset.tid || el.getAttribute('aria-label') || el.textContent!.trim())
  })
}

/** STOP is wholly inside the screen, and a press at its middle and near each end lands on it. */
async function expectStop (page: Page, width: number) {
  // The bar is swapped at 600 px: wait for the one this width gets before looking at or pressing anything.
  await expect(page.locator('.app-header.app-header--phone')).toHaveCount(width < 600 ? 1 : 0)
  await expect.poll(() => page.locator('[data-tid="header-stop"], [data-stop-menu]').evaluate(el => {
    const r = el.getBoundingClientRect()
    const hit = [4, r.width / 2, r.width - 4].every(x => el.contains(document.elementFromPoint(r.x + x, r.y + r.height / 2)))
    return r.x >= 0 && r.right <= document.documentElement.clientWidth && r.width >= 44 && hit
  }), { message: `STOP at ${width} px` }).toBe(true)
}

/** Every stop that leaves the page: over the socket, and by HTTP. */
function countStops (page: Page, calls: Array<{ method: string }>): () => number {
  let posts = 0
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/printer/emergency_stop')) posts++
  })
  return () => posts + calls.filter(c => c.method === 'printer.emergency_stop').length
}

/** The middle of STOP as it is at this moment. */
async function stopMiddle (page: Page): Promise<[number, number]> {
  const box = (await headerStop(page).boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2]
}

/** The stops that left over HTTP, counted beside the socket's. */
const httpStops = new WeakMap<Page, { count: number }>()
function countHttpStops (page: Page) {
  if (httpStops.has(page)) return httpStops.get(page)!
  const seen = { count: 0 }
  httpStops.set(page, seen)
  page.on('request', request => {
    if (request.method() === 'POST' && /\/printer\/emergency_stop(?:\?|$)/.test(request.url())) seen.count++
  })
  return seen
}

type Box = { x: number, y: number, width: number, height: number }

/**
 * Where STOP is once the bar has settled for this width: the same box in every frame for a quarter of a second. The bar
 * lays itself out again a moment after a width change, and a box read before that is a place STOP has already left.
 */
function settledBox (page: Page): Promise<Box | null> {
  return headerStop(page).evaluate(el => new Promise<Box | null>(resolve => {
    const key = (r: DOMRect) => `${r.x},${r.y},${r.width},${r.height}`
    let last = ''
    let since = performance.now()
    const started = since
    const frame = () => {
      const r = el.getBoundingClientRect()
      const now = performance.now()
      if (key(r) !== last) {
        last = key(r)
        since = now
      }
      if (r.width > 0 && now - since >= 250) return resolve({ x: r.x, y: r.y, width: r.width, height: r.height })
      if (now - started > 5000) return resolve(null)
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }))
}

async function pressStop (page: Page, calls: Array<{ method: string }>, width: number) {
  const http = countHttpStops(page)
  const sent = () => calls.filter(c => c.method === 'printer.emergency_stop').length + http.count
  const before = sent()
  // The bar this width gets, then the place STOP has settled in, read just before the press.
  await expect(page.locator('.app-header.app-header--phone')).toHaveCount(width < 600 ? 1 : 0)
  const box = await settledBox(page)
  expect(box, `STOP settled at ${width} px`).not.toBeNull()
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await expect.poll(sent, { message: `a stop sent at ${width} px` }).toBeGreaterThan(before)
}

test('STOP is in view and pressable at every width', async ({ page, open }) => {
  test.setTimeout(150_000)
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/wifi')
  await crowdTheBar(page, printer.report)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 375 })
    await expectStop(page, width)
    await expect.poll(() => underStop(page), { message: `under STOP at ${width} px` }).toEqual([])
    await pressStop(page, printer.calls, width)
  }
})

test('STOP acts on press, also while the bar shifts under the pointer', async ({ page, open, isMobile }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  const stops = countStops(page, printer.calls)
  await open('/wifi')
  if (!isMobile) {
    await crowdTheBar(page, printer.report)
    await page.setViewportSize({ width: 800, height: 375 })
    await expectStop(page, 800)
    const before = stops()
    await page.mouse.move(...await stopMiddle(page))
    await page.mouse.down()
    // Sent before the release, and the bar is another one by then.
    await expect.poll(stops).toBeGreaterThan(before)
    await page.setViewportSize({ width: 390, height: 375 })
    await page.mouse.up()
    await expectStop(page, 390)
    return
  }
  // The phone: the emulated phone cannot change to the computer's bar while running (its width is not taken up), so
  // the bar shifts under the pointer as the save and power buttons come into it, at one width.
  await page.setViewportSize({ width: 390, height: 375 })
  await expectStop(page, 390)
  const before = stops()
  await page.mouse.move(...await stopMiddle(page))
  await page.mouse.down()
  // Sent before the release.
  await expect.poll(stops).toBeGreaterThan(before)
  await crowdTheBar(page, printer.report)
  await page.waitForTimeout(500)
  const pressed = stops()
  await page.mouse.up()
  await page.waitForTimeout(600)
  // The release and its click send nothing more: one press, one stop.
  expect(stops(), 'nothing more after the release').toBe(pressed)
  await expectStop(page, 390)
})

test('STOP is in view and pressable at every width with the print check open', async ({ page, open }) => {
  test.setTimeout(150_000)
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/wifi')
  await crowdTheBar(page, printer.report)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 375 })
    // The print check as Jobs asks it, without the way through Jobs, which differs by width. Persistent: it is still
    // open when STOP has been pressed, so each width gets it open.
    if (width === WIDTHS[0]) {
      await page.evaluate(() => {
        const app = (document.querySelector('.v-application') as any).__vue__
        app.$confirm('', { persistent: true, buttonTrueText: 'Start print', width: 620, preprint: { printer: 'Boxwood', file: 'cube.gcode', wants: 'PLA', loaded: null } })
      })
    }
    await expect(page.locator('.v-dialog--active.m3-confirm-preprint-frame')).toBeVisible()
    await expectStop(page, width)
    await pressStop(page, printer.calls, width)
  }
})

/** The phone bar's widths: a small old phone to the largest ones, upright. */
const PHONE_WIDTHS = [320, 344, 360, 375, 390, 412, 430]

/** Every button and link of the top bar that shows but does not take a press at its middle. */
function unpressable (page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.app-header button, .app-header a')].filter(el => {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') return false
    return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }).map(el => `${el.dataset.tid || el.getAttribute('aria-label') || el.textContent!.trim()} at ${Math.round(el.getBoundingClientRect().x)}+${Math.round(el.getBoundingClientRect().width)}`))
}

async function walkPhoneWidths (page: Page, where: string) {
  for (const width of PHONE_WIDTHS) {
    await page.setViewportSize({ width, height: 800 })
    await expectStop(page, width)
    await expect.poll(() => unpressable(page), { message: `the bar of ${where} at ${width} px`, timeout: 5000 }).toEqual([])
  }
}

for (const signedIn of [false, true]) {
  test.describe(`the phone bar, signed ${signedIn ? 'in' : 'out'}`, () => {
    test.use({ signedIn })

    for (const crowded of [false, true]) {
      test(`every button is pressable beside STOP on a printer page${crowded ? ', with a change to save, a power switch and a notice' : ''}`, async ({ page, open }) => {
        test.setTimeout(150_000)
        const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await open('/wifi')
        if (crowded) {
          await crowdTheBar(page, printer.report)
          printer.report({ webhooks: { state: 'ready', state_message: '' }, configfile: { warnings: [{ type: 'deprecated_option', message: 'An old option', section: 'extruder', option: 'x', value: null }], save_config_pending: true, save_config_pending_items: {} } })
        }
        await walkPhoneWidths(page, 'a printer page')
      })
    }

    // Up to 420 px the lock-up is one name, which gives way last (KAN-13411): the stop and every button take a press
    // with the longest names, the printer's and, with the switch turned round, MUON3D in place of CONTROL.
    for (const longest of ['printer', 'mark'] as const) {
      test(`every button is pressable beside STOP on a printer page, with the longest ${longest === 'printer' ? "printer's name" : 'name, MUON3D'}`, async ({ page, open }) => {
        test.setTimeout(150_000)
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        await open('/wifi')
        if (longest === 'printer') {
          await page.evaluate(() => {
            const store = (document.querySelector('.v-application') as any).__vue__.$store
            store.commit('config/setUiSettings', { general: { instanceName: 'The very long printer name in the far workshop by the window' } })
          })
        } else {
          await page.addStyleTag({ content: '.suite { --suite-narrow-mark: inline !important; --suite-narrow-product: none !important; }' })
        }
        await walkPhoneWidths(page, `a printer page with the longest ${longest === 'printer' ? "printer's name" : 'name'}`)
        // Where the bar is tightest, the bell ends before the stop begins and nothing scrolls sideways.
        for (const width of [321, 341, 360, 420]) {
          await page.setViewportSize({ width, height: 800 })
          await expectStop(page, width)
          await expect.poll(() => page.evaluate(() => {
            const bell = document.querySelector('.app-header .muon-notices__bell')!.getBoundingClientRect()
            const stop = document.querySelector('.app-header [data-tid="header-stop"]')!.getBoundingClientRect()
            const sideways = document.documentElement.scrollWidth - document.documentElement.clientWidth
            return bell.right <= stop.left && sideways <= 0
          }), { message: `the bell clear of STOP at ${width} px` }).toBe(true)
        }
      })
    }
  })
}

test.describe('the phone bar over Account, a printer open behind it', () => {
  test.use({ signedIn: true })

  test('every button is pressable beside STOP', async ({ page, account, models }) => {
    test.setTimeout(150_000)
    account.identity ??= { declared_age: 34, declared_at: 1_790_000_000, can_community: true, can_public: true, identity_public: false, revision: 1, projection_pending: false }
    models.community ??= fakeCommunity()
    const origin = `http://localhost:${VITE_PORT}`
    await page.addInitScript(([url]) => { localStorage.setItem('muon.cloud.url', url) }, [origin])
    await page.route(`${origin}/v1/**`, route => answerConsole(route, account))
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/settings/community')
    await ready(page)
    await expect(page.locator('[data-stop-menu]')).toBeVisible()
    await walkPhoneWidths(page, 'Account')
  })
})
