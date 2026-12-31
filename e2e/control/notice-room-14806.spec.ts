import { appearance, changeNotice, enlarge, longest, lostReply, showNotice } from './notice-helpers'
import type { Locator, Page } from '@playwright/test'
import { noticeCases } from '../../tests/notice-cases'
import { expect, ready, test } from '../fixtures'
import { useAppearance } from '../theme'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'
import { NEARBY, threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })

const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [768, 1024], [1280, 800]]
const printerMenu = (page: Page) => page.locator('.menuable__content__active:visible').filter({ has: page.locator('[data-action="estop"]') })
const actions = (page: Page) => [page.getByTestId('stop-try-again'), page.getByTestId('stop-close')]

async function settle (page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    await frame()
    await frame()
    await Promise.all(document.getAnimations()
      .filter(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
      .map(a => a.finished.catch(() => {})))
    await frame()
  })
}

async function notice (page: Page) {
  await showNotice(page)
  await settle(page)
}

async function keyboard (page: Page) {
  // Keep the layout viewport unchanged, as on a phone with the keyboard up.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: Math.round(innerHeight * 0.58) })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  await settle(page)
}

async function hit (target: Locator) {
  await expect(target).toBeVisible()
  const sample = await target.evaluate(el => {
    const r = el.getBoundingClientRect()
    const view = window.visualViewport!
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const top = document.elementFromPoint(x, y)
    return {
      x,
      y,
      inside: r.top >= view.offsetTop && r.bottom <= view.offsetTop + view.height &&
        r.left >= view.offsetLeft && r.right <= view.offsetLeft + view.width,
      received: el.contains(top),
      by: top?.closest('[data-tid]')?.getAttribute('data-tid') ?? top?.tagName
    }
  })
  expect.soft(sample, String(target)).toMatchObject({ inside: true, received: true })
}

async function short (page: Page, panel: Locator, ...targets: Locator[]) {
  await settle(page)
  const banner = page.getByTestId('stop-notice')
  const title = banner.locator('strong')
  await expect(banner.locator('.stop-notice__strip b')).toHaveText('Not confirmed')
  await hit(banner.locator('.stop-notice__strip small'))
  await expect(title).toHaveCSS('white-space', 'nowrap')
  await expect(title).toHaveCSS('text-overflow', 'ellipsis')
  await expect(page.getByTestId('stop-close')).toBeHidden()
  const strip = (await banner.boundingBox())!
  const header = (await page.locator('.app-header').boundingBox())!
  expect(strip.y).toBeGreaterThanOrEqual(header.y + header.height)
  expect(strip.height).toBeLessThanOrEqual(48)
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(strip.y + strip.height)
  for (const target of [...targets, page.getByTestId('stop-try-again')]) await hit(target)
}

async function fullHeading (page: Page) {
  const strip = page.locator('.stop-notice__strip')
  if (page.viewportSize()!.width < 600) {
    await whole(strip.locator('b'))
    await expect(strip.locator('small')).toBeHidden()
  } else await expect(strip).toBeHidden()
}

async function full (page: Page) {
  await settle(page)
  await fullHeading(page)
  for (const action of actions(page)) await hit(action)
  await expect(page.locator('.stop-notice strong')).not.toHaveCSS('white-space', 'nowrap')
  return read(page)
}

async function read (page: Page) {
  const text = page.locator('.stop-notice__text')
  const positions = () => Promise.all(actions(page).map(el => el.boundingBox()))
  const before = await positions()
  const result = await text.evaluate(el => {
    const r = el.getBoundingClientRect()
    const scroll = window.scrollY
    el.scrollTop = 0
    const start = el.firstElementChild!.getBoundingClientRect().top
    el.scrollTop = el.scrollHeight
    const end = el.lastElementChild!.getBoundingClientRect().bottom
    const inside = start >= r.top - 1 && end <= r.bottom + 1 && el.scrollWidth <= el.clientWidth
    const scrolled = el.scrollTop
    return { inside, scrolled, pageStill: scroll === window.scrollY, overflow: getComputedStyle(el).overflowY }
  })
  expect(result).toMatchObject({ inside: true, pageStill: true, overflow: 'auto' })
  await settle(page)
  expect(await positions()).toEqual(before)
  await text.evaluate(el => { el.scrollTop = 0 })
  return result.scrolled
}

async function fixedAdvice (page: Page) {
  const more = page.locator('.stop-notice__more')
  const advice = more.locator('small')
  const cue = more.locator('span')
  const words = page.locator('.stop-notice__text')
  await expect(advice).toHaveText('Switch it off at the power')
  await expect(cue).toContainText('More')
  const before = await advice.boundingBox()
  for (const end of [false, true]) {
    const top = await words.evaluate((el, end) => {
      el.scrollTop = end ? el.scrollHeight : 0
      return el.scrollTop
    }, end)
    if (end) expect(top).toBeGreaterThan(0)
    await whole(advice)
    await whole(cue)
    expect(await advice.boundingBox()).toEqual(before)
  }
  await words.evaluate(el => { el.scrollTop = 0 })
  expect(await page.getByTestId('stop-notice').ariaSnapshot()).not.toContain('Switch it off at the power')
}

async function longNotice (page: Page) {
  await longest(page)
  const words = page.locator('.stop-notice__text')
  await expect(words).toContainText(`Treat ${'M'.repeat(40)} as still running: use the stop on its own screen if it shows one, or switch it off at the power.`)
  await expect(words).toContainText('It will not be sent later.')
  await settle(page)
}

test('at 1280 the entire long notice is in view without scrolling', async ({ page, open }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/wifi')
  await longNotice(page)
  expect(await full(page)).toBe(0)
  await expect(page.locator('.stop-notice__more')).toBeHidden()
  const words = page.locator('.stop-notice__text')
  expect(await words.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true)
  for (const line of await words.locator('strong, span').all()) await hit(line)
  await hit(headerStop(page))
})

for (const [width, height] of sizes) {
  for (const theme of ['light', 'dark'] as const) {
    for (const scale of [100, 150]) {
      test.describe(`${width}x${height} ${theme} ${scale}%`, () => {
        test.use({ viewport: { width, height }, colorScheme: theme })

        test.beforeEach(async ({ page }) => {
          await useAppearance(page, theme)
        })

        async function prepare (page: Page) {
          await expect(page.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
          if (scale === 150) await enlarge(page)
          await settle(page)
        }

        test('search and notice actions', async ({ page, open }) => {
          await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
          await open('/wifi')
          await prepare(page)
          await notice(page)
          const words = page.locator('.stop-notice__text')
          const before = await words.textContent()
          const scroll = await full(page)
          if (width === 320 && scale === 150) {
            expect(scroll).toBeGreaterThan(0)
            await fixedAdvice(page)
          }
          await page.keyboard.press('Control+k')
          const bar = page.getByTestId('command-bar')
          await bar.locator('input').fill('Emergency stop')
          const row = page.getByTestId('command-estop')
          await expect(row).toBeVisible()
          for (const raised of [false, true]) {
            if (raised) await keyboard(page)
            await short(page, bar, headerStop(page), row, bar.getByRole('button', { name: 'Close' }))
            expect(await words.textContent()).toBe(before)
            const alert = page.getByRole('alert').filter({ has: words })
            expect(await alert.ariaSnapshot()).toContain('It will not be sent later.')
          }
          await page.keyboard.press('Escape')
          await expect(bar).toBeHidden()
          await full(page)
          expect(await words.textContent()).toBe(before)
        })

        test('printer switcher', async ({ page, open }) => {
          await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
          await open('/wifi')
          await prepare(page)
          await notice(page)
          const button = page.getByTestId('printer-switch').first()
          await hit(button)
          await button.click()
          const panel = page.locator(width < 600 ? '.printer-switch__sheet.v-dialog--active' : '.printer-switch__menu:visible')
          const find = panel.getByTestId('find-printer')
          await expect(find).toBeVisible()
          await short(page, panel, headerStop(page), find)
          const dots = panel.locator('.muon-card__menu').first()
          await dots.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await short(page, panel, headerStop(page), dots)
          await find.focus()
          await find.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
          await keyboard(page)
          await short(page, panel, headerStop(page), find)
          // A keyboard which also resizes the layout viewport.
          await page.setViewportSize({ width, height: Math.round(height * 0.58) })
          await settle(page)
          await expect.poll(() => panel.evaluate(el => el.getBoundingClientRect().bottom <= window.visualViewport!.height + 1)).toBe(true)
          await dots.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await short(page, panel, headerStop(page), dots)
        })

        test.describe('printers', () => {
          test.use({ signedIn: true })
          for (const view of ['cards', 'list']) {
            if (width === 320 && scale === 150) {
              test(`${view} gives the long notice the space above the first menu`, async ({ page }) => {
                await threeNearby(page, view)
                await prepare(page)
                await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
                await longNotice(page)
                const dots = page.locator('.printer-more:visible').first()
                await hit(dots)
                const banner = (await page.getByTestId('stop-notice').boundingBox())!
                const gap = (await dots.boundingBox())!.y - banner.y - banner.height
                expect(gap).toBeGreaterThan(0)
                // 4 px kept free + under 1 for whole pixels (StopNotice.vue) + under 1 where the notice's rows end = under 6.
                expect(gap).toBeLessThan(6)
                await fixedAdvice(page)
                await hit(dots)
                await full(page)
              })
            }
            test(view, async ({ page }) => {
              await threeNearby(page, view)
              await prepare(page)
              await notice(page)
              const dots = page.locator('.printer-more:visible')
              await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
              await hit(dots.first())
              const banner = (await page.getByTestId('stop-notice').boundingBox())!
              expect((await dots.first().boundingBox())!.y).toBeGreaterThan(banner.y + banner.height)
              await full(page)
              for (const raised of [false, true]) {
                if (raised) await page.setViewportSize({ width, height: Math.round(height * 0.58) })
                for (const button of [dots.first(), dots.last()]) {
                  await button.evaluate(el => {
                    const top = document.querySelector('.stop-notice')!.getBoundingClientRect().bottom
                    const bottom = document.querySelector('.app-tab-bar__tabs')?.getBoundingClientRect().top ?? innerHeight
                    const r = el.getBoundingClientRect()
                    window.scrollBy({ top: r.y + r.height / 2 - (top + bottom) / 2, behavior: 'instant' })
                  })
                  await settle(page)
                  await hit(button)
                  await button.click()
                  const menu = printerMenu(page)
                  const row = menu.locator('[data-action="estop"]')
                  await expect(row).toBeVisible()
                  await short(page, menu, row, button)
                  await page.keyboard.press('Escape')
                  await expect(row).toBeHidden()
                  await full(page)
                }
              }
            })
          }
        })
      })
    }
  }
}

for (const signedIn of [false, true]) {
  test.describe(signedIn ? 'header menu' : 'phone account menu', () => {
    test.use({ signedIn, viewport: { width: 320, height: 568 } })
    test('a keyboard stop closes the open menu and reveals the verdict', async ({ page }) => {
      const printer = await appearance(page)
      await page.locator('.app-header [data-stop-menu]:visible').click()
      const menu = page.locator('.menuable__content__active:visible')
      await probe(page, menu)
      await page.keyboard.press('Control+Shift+E')
      await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
      // A closing menu drops its active class before it has faded, so ask for the layer itself.
      await expect(page.locator('.v-menu__content:visible')).toHaveCount(0)
      await expect(page.locator('.stop-notice__strip b')).toHaveText('Stopped')
      await restored(page)
    })

    test('a long title is cut visually and restored when the menu closes', async ({ page }) => {
      await appearance(page)
      await showNotice(page, { printerName: 'M1 '.repeat(50) })
      const title = page.locator('.stop-notice strong')
      const whole = await title.textContent()
      await page.locator('.app-header [data-stop-menu]:visible').click()
      const panel = page.locator('.menuable__content__active:visible')
      const row = panel.getByTestId('estop')
      await expect(row).toBeVisible()
      await short(page, panel, row)
      expect(await title.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
      expect(await title.textContent()).toBe(whole)
      await page.keyboard.press('Escape')
      await expect(row).toBeHidden()
      await full(page)
      expect(await title.textContent()).toBe(whole)
    })
  })
}

test.describe('a finger already down', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })

  async function hold (page: Page, target: Locator) {
    await settle(page)
    await hit(target)
    const cdp = await page.context().newCDPSession(page)
    const box = (await target.boundingBox())!
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    expect(await target.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point)).toBe(true)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }

  for (const control of ['ordinary command', 'Close']) {
    test(`lifting on ${control} after the notice arrives belongs to that control`, async ({ page, open }) => {
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await useAppearance(page, 'dark')
      await open('/wifi')
      await page.keyboard.press('Control+k')
      const bar = page.getByTestId('command-bar')
      const ordinary = control === 'ordinary command'
      await bar.locator('input').fill(ordinary ? 'theme: light' : 'Emergency stop')
      const button = ordinary ? page.getByTestId('command-theme-light') : bar.getByRole('button', { name: 'Close' })
      await expect(button).toBeVisible()
      await settle(page)
      const before = await button.boundingBox()
      const up = await hold(page, button)
      await changeNotice(page, { phase: 'failed', printerName: 'M1', why: 'unconfirmed', trying: false })
      await settle(page)
      await hit(button)
      await hit(headerStop(page))
      await expect(page.locator('.stop-notice__strip b')).toHaveText('Not confirmed')
      await expect(page.locator('.muon-shell')).not.toHaveAttribute('data-notice-room', '')
      expect(await button.boundingBox()).toEqual(before)
      await up()
      await expect(bar).toBeHidden()
      await full(page)
      if (ordinary) await expect(page.locator('.v-application').first()).toHaveClass(/theme--light/)
      expect(printer.called('printer.emergency_stop')).toHaveLength(0)
    })
  }

  test('a mouse press stays on its row as the notice goes away', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await useAppearance(page, 'dark')
    await open('/wifi')
    await notice(page)
    await page.keyboard.press('Control+k')
    const bar = page.getByTestId('command-bar')
    await bar.locator('input').fill('theme: light')
    const row = page.getByTestId('command-theme-light')
    await short(page, bar, row)
    await row.hover()
    const before = await row.boundingBox()
    await page.mouse.down()
    await changeNotice(page, { phase: 'idle' })
    await expect(page.getByTestId('stop-notice')).toHaveCount(0)
    expect(await row.boundingBox()).toEqual(before)
    await page.mouse.up()
    await expect(bar).toBeHidden()
    await expect(page.locator('.v-application').first()).toHaveClass(/theme--light/)
    expect(printer.called('printer.emergency_stop')).toHaveLength(0)
  })

  test('the stop row sends at landing, before the notice and lift can take the row away', async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    printer.state.answers['printer.emergency_stop'] = 'ok'
    await open('/wifi')
    await page.keyboard.press('Control+k')
    await page.getByTestId('command-bar').locator('input').fill('Emergency stop')
    const row = page.getByTestId('command-estop')
    await expect(row).toBeVisible()
    expect(printer.called('printer.emergency_stop')).toHaveLength(0)
    const up = await hold(page, row)
    await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
    await expect(page.getByTestId('stop-notice')).toBeVisible()
    await expect(page.getByTestId('command-bar')).toBeHidden()
    await restored(page)
    await up()
    await page.waitForTimeout(600)
    expect(printer.called('printer.emergency_stop')).toHaveLength(1)
    await hit(headerStop(page))
  })
})

// Record every row on both frames of each change, including a notice that
// goes away while the layer still owns the room it opened with.
async function probe (page: Page, panel: Locator, reserved = false) {
  await expect(panel).toBeVisible()
  await settle(page)
  const samples = await panel.evaluate(async (el, reserved) => {
    const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
    const frames = []
    for (const phase of reserved ? ['failed', 'idle', 'sending', 'failed'] : ['idle', 'sending', 'failed', 'idle']) {
      const start = performance.now()
      Object.assign(stopState, { phase, printerName: 'M1', why: 'unconfirmed', trying: false })
      for (let i = 0; i < 2; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve))
        const rows = [el, ...el.querySelectorAll('button, input, a, .v-list-item, .muon-card, [role="menuitem"]')]
        const boxes = rows.map(row => row.getBoundingClientRect().toJSON())
        const notice = document.querySelector('.stop-notice')
        const stop = el.querySelector('[data-action="estop"], [data-tid="estop"], [data-tid="command-estop"]')
        const r = stop?.getBoundingClientRect()
        const layer = el.closest('.home-card-menu[data-pinned]') ?? el.closest('.v-dialog__content, .v-menu__content')!
        const above = notice && Number(getComputedStyle(layer).zIndex) > Number(getComputedStyle(notice).zIndex)
        const clear = (!notice || above === !!stop) && (!r || stop!.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
        frames.push({ phase, ms: performance.now() - start, boxes, clear, visible: !!notice, room: el.closest('.muon-shell')?.hasAttribute('data-notice-room') })
      }
    }
    return frames
  }, reserved)
  await test.info().attach('layer frames', { body: JSON.stringify(samples), contentType: 'application/json' })
  expect(samples[0].boxes.length).toBeGreaterThan(1)
  for (const sample of samples) expect(sample).toMatchObject({ boxes: samples[0].boxes, clear: true, visible: sample.phase !== 'idle', room: reserved })
}

test.describe('menu position', () => {
  test.use({ signedIn: true, viewport: { width: 320, height: 568 } })
  for (const view of ['cards', 'list']) {
    test(`frame probe on ${view} through arrival, change and dismissal`, async ({ page }) => {
      await threeNearby(page, view)
      await page.locator('.printer-more:visible').first().click()
      const menu = printerMenu(page)
      await hit(menu.locator('[data-action="estop"]'))
      await probe(page, menu)
    })
  }
})

for (const width of [390, 1280]) {
  for (const layer of ['search', 'list']) {
    test(`frame probe on ${layer} at ${width}px`, async ({ page, open }) => {
      await page.setViewportSize({ width, height: 844 })
      await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await open('/wifi')
      const search = layer === 'search'
      const panel = page.locator(search ? '.command-bar' : '.muon-switcher:visible')
      for (const reserved of [false, true]) {
        if (reserved) await notice(page)
        if (search) {
          await page.keyboard.press('Control+k')
          await probe(page, panel, reserved)
          await panel.locator('input').fill('Emergency stop')
          await expect(page.getByTestId('command-estop')).toBeVisible()
        } else await page.getByTestId('printer-switch').first().click()
        await probe(page, panel, reserved)
        await page.keyboard.press('Escape')
        await expect(panel).toBeHidden()
      }
    })
  }
}

/** Six saved printers, three nearby and one printing, with a message and the notice over the page. */
async function crowded (page: Page, account: { printers: unknown[] }, view: string, width: number, height: number) {
  account.printers = Array.from({ length: 6 }, (_, i) => ({
    id: String(i + 1).repeat(8), name: `M1 ${i + 1}`, online: i % 2 === 0, model: 'M1', state: 'idle', role: i % 3 === 2 ? 'viewer' : undefined
  }))
  await page.route('**/v1/printers/*/access', route => route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, json: {} }))
  const { printer } = await threeNearby(page, view)
  await page.setViewportSize({ width, height })
  await printer.offline()
  await page.evaluate(async () => {
    const { EventBus } = await import(/* @vite-ignore */ ['', 'src', 'eventBus.ts'].join('/'))
    EventBus.$emit('The file could not be read. Try again, or choose another one from this computer.', { type: 'warning', timeout: 0 })
  })
  await notice(page)
  await expect(page.locator('.m3-toast').first()).toBeVisible()
}

/** Whether an open menu keeps under the notice, and how many three dots it lies over. */
const against = (row: Locator) => row.evaluate(el => {
  const menu = el.closest('.v-menu__content')!.getBoundingClientRect()
  const edge = document.querySelector('.stop-notice')!.getBoundingClientRect().bottom
  const collisions = [...document.querySelectorAll('.printer-more')].filter(other => {
    const r = other.getBoundingClientRect()
    return Math.min(r.right, menu.right) > Math.max(r.left, menu.left) &&
      Math.min(r.bottom, menu.bottom) > Math.max(r.top, menu.top)
  })
  return { clear: menu.top >= edge + 8, collisions: collisions.length }
})

test.describe('neighbouring printers', () => {
  test.use({ signedIn: true })

  for (const [view, width, height] of [
    ['cards', 320, 568], ['cards', 390, 844], ['cards', 1280, 420], ['cards', 1440, 900], ['list', 1440, 900]
  ] as const) {
    test(`${view} ${width}x${height} leaves every neighbour clear below the notice`, async ({ page, account, hasTouch }) => {
      await crowded(page, account, view, width, height)
      const banner = page.getByTestId('stop-notice')
      if (width < 600) {
        const bounds = (await banner.boundingBox())!
        expect(bounds.x).toBe(12)
        expect(bounds.width).toBe(width - 24)
      }
      const dots = page.locator('.printer-more:visible')
      const row = page.locator('.menuable__content__active:visible [data-action="estop"]')
      const reached = new Set<string>()
      const count = await dots.count()
      expect(count).toBeGreaterThan(3)
      for (let step = 0; step <= 60 && reached.size < count; step++) {
        const last = await page.evaluate(y => {
          window.scrollTo({ top: y, behavior: 'instant' })
          return y >= document.documentElement.scrollHeight - innerHeight
        }, step * height / 5)
        await settle(page)
        for (const button of await dots.all()) {
          const label = await button.getAttribute('aria-label')
          if (!label || reached.has(label)) continue
          const point = await button.evaluate(el => {
            const r = el.getBoundingClientRect()
            const x = r.x + r.width / 2
            const y = r.y + r.height / 2
            return r.top >= 0 && r.bottom <= innerHeight && el.contains(document.elementFromPoint(x, y)) ? { x, y } : null
          })
          if (!point) continue
          if (hasTouch) await page.touchscreen.tap(point.x, point.y)
          else await page.mouse.click(point.x, point.y)
          await expect(row).toBeVisible()
          await short(page, printerMenu(page), row, button)
          const before = await row.boundingBox()
          await page.waitForTimeout(600)
          expect(await row.boundingBox()).toEqual(before)
          expect(await against(row)).toEqual({ clear: true, collisions: 0 })
          reached.add(label)
          await page.keyboard.press('Escape')
          await expect(row).toBeHidden()
          await settle(page)
        }
        if (last) break
      }
      expect(reached.size).toBe(count)
    })
  }

  // The walk above opens each menu only where its scroll steps happen to leave the page, and a font's few pixels decide
  // where another printer's dots stand then. Here those of the Printing now card are put at one height after another.
  test('cards 1280x420 keeps a menu off another printer\'s dots at every height they can stand', async ({ page, account }) => {
    await crowded(page, account, 'cards', 1280, 420)
    const other = page.getByRole('button', { name: 'Printing options for Boxwood' })
    const mine = page.getByRole('button', { name: 'More actions for M1 3' })
    const row = page.locator('.menuable__content__active:visible [data-action="estop"]')
    const at = await other.evaluate(el => el.getBoundingClientRect().top + window.scrollY)
    for (let top = 150; top <= 222; top += 8) {
      await page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), at - top)
      await settle(page)
      await mine.click()
      await expect(row).toBeVisible()
      await short(page, printerMenu(page), row, mine, other)
      expect.soft(await against(row), `the other dots at ${top}`).toEqual({ clear: true, collisions: 0 })
      await page.keyboard.press('Escape')
      await expect(row).toBeHidden()
    }
  })
})

// Both ends of the words must take the hit, even when a longer sibling
// would otherwise paint over them or force them outside the strip.
async function whole (target: Locator) {
  await hit(target)
  expect(await target.evaluate(el => {
    const box = el.getBoundingClientRect()
    const strip = el.closest('.stop-notice')!.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(el)
    const words = range.getBoundingClientRect()
    return {
      fits: words.left >= box.left - 1 && words.right <= box.right + 1 &&
        box.left >= strip.left && box.right <= strip.right && box.top >= strip.top && box.bottom <= strip.bottom,
      clear: [words.left + 1, words.right - 1].every(x => el.contains(document.elementFromPoint(x, box.top + box.height / 2)))
    }
  }), String(target)).toEqual({ fits: true, clear: true })
}

test.describe('phone notice above the words', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } })

  test.describe('on the printers page', () => {
    test.use({ signedIn: true })

    test('at 150% even negative room leaves the whole verdict, actions and advice', async ({ page }) => {
      await threeNearby(page, 'list')
      await enlarge(page)
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await settle(page)
      // Move the first opener up without changing its width or the page scroll.
      await page.locator('.printer-more:visible').first().evaluate(el => {
        const button = el as HTMLElement
        button.style.transform = `translateY(${58 - el.getBoundingClientRect().top}px)`
      })
      await longNotice(page)
      const banner = page.getByTestId('stop-notice')
      const title = banner.locator('.stop-notice__strip b')
      await expect(title).toHaveText('NOT stopped')
      await whole(title)
      await whole(actions(page)[0])
      await hit(actions(page)[1])
      await whole(banner.locator('.stop-notice__more small'))
      await whole(banner.locator('.stop-notice__more span'))
      expect(await banner.evaluate(el => {
        const box = el.getBoundingClientRect()
        const bounds = (selector: string) => el.querySelector(selector)!.getBoundingClientRect()
        const name = el.querySelector('bdi')!
        const advice = bounds('.stop-notice__more')
        const retry = bounds('[data-tid="stop-try-again"]')
        return {
          negative: parseInt(getComputedStyle(el).getPropertyValue('--notice-space')) < 0,
          clippedName: name.clientWidth > 0 && name.clientWidth < name.scrollWidth,
          ordered: bounds('b').bottom <= retry.top && retry.bottom <= advice.top && advice.bottom <= box.bottom,
          words: bounds('.stop-notice__text').height
        }
      })).toEqual({ negative: true, clippedName: true, ordered: true, words: 0 })
    })

    for (const width of [320, 390]) {
      test(`same boxes through list arrival, banner and viewport changes at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 568 })
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        // The offline banner is part of the cards view.
        await page.goto('/?view=cards')
        await ready(page)
        await expect(page.locator('.printers')).toBeVisible()
        await longNotice(page)
        const positions = () => Promise.all(actions(page).map(action => action.boundingBox()))
        const before = await positions()
        const arrival = page.locator(`.printer-more[aria-label$=" ${NEARBY[0].name}"]`).first()
        await expect(arrival).toHaveCount(0)
        const check = async () => {
          await settle(page)
          expect(await positions()).toEqual(before)
          for (const action of actions(page)) await hit(action)
        }
        await page.evaluate(async printers => {
          const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services/muon-cloud/state.ts'].join('/'))
          cloudState.printers = printers.map(({ id, name }) => ({
            id, name, online: true, model: 'M1', state: 'idle', role: 'owner', shared: false, last_seen_at: null
          }))
        }, NEARBY)
        await expect(arrival).toBeVisible()
        await check()
        for (const online of [false, true]) {
          await page.evaluate(async online => {
            const { networkState } = await import(/* @vite-ignore */ ['', 'src', 'services/connection/network.ts'].join('/'))
            networkState.online = online
          }, online)
          await expect(page.locator('.home-note--offline')).toHaveCount(online ? 0 : 1)
          await check()
        }
        for (const height of [476, 640]) {
          await page.setViewportSize({ width, height })
          await check()
        }
      })
    }
  })

  for (const width of [320, 390]) {
    test(`a touch at the old retry centre lands on the first Not confirmed frame at ${width}px`, async ({ page, open }) => {
      await page.setViewportSize({ width, height: 568 })
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      printer.state.answers['printer.emergency_stop'] = 'ok'
      await open('/wifi')
      // Establish a real retry target on the fake printer.
      await headerStop(page).click()
      await expect(page.locator('.stop-notice--stopped')).toBeVisible()
      await notice(page)
      const before = await Promise.all(actions(page).map(action => action.boundingBox()))
      const box = before[0]!
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      const cdp = await page.context().newCDPSession(page)
      const calls = printer.called('printer.emergency_stop').length
      const samples = await page.evaluate(async point => {
        const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
        Object.assign(stopState, { phase: 'sending', why: null, noWay: false })
        await frame()
        const verdict = () => document.querySelector('.stop-notice__strip b')?.textContent
        const sending = verdict()
        const absent = !document.querySelector('[data-tid="stop-try-again"]')
        const start = performance.now()
        Object.assign(stopState, { phase: 'failed', why: 'unconfirmed', printerName: 'M'.repeat(40) })
        await frame()
        const boxes = ['stop-try-again', 'stop-close'].map(id => {
          const { x, y, width, height } = document.querySelector(`[data-tid="${id}"]`)!.getBoundingClientRect()
          return { x, y, width, height }
        })
        const target = document.elementFromPoint(point.x, point.y)?.closest('button')?.dataset.tid
        return { sending, absent, verdict: verdict(), boxes, target, ms: performance.now() - start }
      }, point)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
      await test.info().attach('retry frame', { body: JSON.stringify(samples), contentType: 'application/json' })
      expect(samples).toMatchObject({ sending: 'Sending', absent: true, verdict: 'Not confirmed', boxes: before, target: 'stop-try-again' })
      await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(calls + 1)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(page.locator('.stop-notice--stopped')).toBeVisible()
      expect(printer.called('printer.emergency_stop')).toHaveLength(calls + 1)
      await hit(headerStop(page))
    })
  }
})

test.describe('narrow retry position', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  for (const scale of [100, 150]) {
    test(`the retry box stays put through Sending and Not confirmed at ${scale}%`, async ({ page, open }) => {
      await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await open('/wifi')
      if (scale === 150) {
        await page.addStyleTag({ content: '.stop-notice { font-size: 22.5px !important } .stop-notice .cbtn { font-size: 21px !important }' })
      }
      await notice(page)
      await page.keyboard.press('Control+k')
      await expect(page.getByTestId('command-bar')).toBeVisible()
      const retry = page.getByTestId('stop-try-again')
      const verdict = page.locator('.stop-notice__strip b')
      const change = async (why: string | null, expected: string) => {
        await changeNotice(page, { phase: why ? 'failed' : 'sending', why, printerName: 'M1', noWay: false })
        await expect(verdict).toHaveText(expected)
        await settle(page)
      }
      await change('withheld', 'Not sent')
      await whole(retry)
      const before = (await retry.boundingBox())!
      expect(before.width).toBe(78)
      await change(null, 'Sending')
      await expect(retry).toHaveCount(0)
      for (const [why, expected] of [['unconfirmed', 'Not confirmed'], ['unreachable', 'NOT reached']]) {
        await change(why, expected)
        await whole(retry)
        expect(await retry.boundingBox()).toEqual(before)
      }
    })
  }
})

test.describe('short verdict at 150% text', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  test('only the 40-letter name gives way, including when another printer stopped', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await open('/wifi')
    await enlarge(page)
    await notice(page)
    await page.keyboard.press('Control+k')
    await expect(page.getByTestId('command-bar')).toBeVisible()
    await settle(page)
    const strip = page.locator('.stop-notice__strip')
    for (const [state, expected] of noticeCases) {
      await test.step(JSON.stringify(state), async () => {
        await changeNotice(page, {
          printerName: 'M'.repeat(40),
          why: null,
          noWay: false,
          silentOther: false,
          offline: false,
          trying: false,
          nothingSent: false,
          savedThere: false,
          learnedStopped: null,
          newIdentity: false,
          newKnown: false,
          setUpAfresh: false,
          ...state
        })
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
        const verdict = strip.locator('b')
        await expect(verdict).toHaveText(expected)
        expect(await verdict.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        await whole(verdict)
        if (state.phase !== 'none') {
          const name = strip.locator('bdi')
          await expect(name).toHaveCSS('text-overflow', 'ellipsis')
          expect(await name.evaluate(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth &&
            el.getBoundingClientRect().left > el.previousElementSibling!.getBoundingClientRect().right)).toBe(true)
        }
        if (state.phase === 'failed' || state.noWay) {
          const advice = strip.locator('small')
          await expect(advice).toHaveText('Switch it off at the power')
          await whole(advice)
          expect(await advice.evaluate(el => el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().top >= el.parentElement!.firstElementChild!.getBoundingClientRect().bottom - 1)).toBe(true)
        } else if (state.phase === 'stopped' && state.silentOther) {
          await expect(strip.locator('small')).toHaveText('Another printer: no answer')
          await whole(strip.locator('small'))
        } else await expect(strip.locator('small')).toHaveCount(0)
        const retry = page.getByTestId('stop-try-again')
        if (state.phase === 'failed' && state.why !== 'unsent') await whole(retry)
        else await expect(retry).toHaveCount(0)
        await expect(strip).toHaveAttribute('aria-hidden', 'true')
        const snapshot = await page.getByTestId('stop-notice').ariaSnapshot()
        expect(snapshot).not.toContain('Switch it off at the power')
        if (state.learnedStopped) expect(snapshot).toContain('M2 stopped.')
      })
    }
  })
})

async function restored (page: Page) {
  await expect(page.getByTestId('stop-close')).toBeVisible()
  await fullHeading(page)
  await expect(page.locator('.stop-notice strong')).not.toHaveCSS('white-space', 'nowrap')
  await hit(page.getByTestId('stop-close'))
}

test.describe('after the press', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  for (const view of ['cards', 'list']) {
    test(`${view} closes on its stop and shows the full notice`, async ({ page }) => {
      const { sent } = await threeNearby(page, view)
      await page.getByRole('button', { name: new RegExp(`^(More actions for|Options for) ${NEARBY[0].name}$`) }).first().click()
      const row = printerMenu(page).locator('[data-action="estop"]')
      await row.click()
      await expect(row).toBeHidden()
      await expect(page.locator('.stop-notice strong')).toContainText('stopped.')
      await restored(page)
      expect([...new Set(sent)]).toEqual([NEARBY[0].at])
    })
  }

  test('the phone account entry closes its menu as the stop goes', async ({ page }) => {
    const printer = await appearance(page)
    await page.locator('.app-header [data-stop-menu]:visible').click()
    const row = page.locator('.acct-menu__stop:visible')
    await probe(page, page.locator('.muon-account__menu:visible'))
    await row.click()
    await expect(row).toBeHidden()
    await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
    await restored(page)
  })
})

for (const reserved of [false, true]) {
  test.describe(`opening a pinned card with room ${reserved}`, () => {
    test.use({ viewport: { width: 320, height: 360 }, hasTouch: true })

    test('no row under the opening finger from landing through 600 ms after the first frame', async ({ page }) => {
      const { sent, printer } = await threeNearby(page, 'cards')
      const dots = page.locator('.hcard__more:visible').first()
      if (reserved) await notice(page)
      await dots.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      // The notice lies over the scrolled page, so the dots must be below its edge to be pressed at all.
      if (reserved) {
        await dots.evaluate(el => {
          const edge = document.querySelector('.stop-notice')!.getBoundingClientRect().bottom
          window.scrollBy({ top: el.getBoundingClientRect().top - edge - 8, behavior: 'instant' })
        })
      }
      await settle(page)
      await hit(dots)
      const point = await dots.evaluate(el => {
        const r = el.getBoundingClientRect()
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2
        const frames: { ms: number, under: boolean, right: number, top: number }[] = []
        el.addEventListener('touchstart', e => {
          const sample = () => {
            const pin = document.querySelector('.home-card-menu[data-pinned]')
            const ms = performance.now() - e.timeStamp
            if (pin) {
              const box = pin.getBoundingClientRect()
              const under = !!document.elementFromPoint(x, y)?.closest('.home-card-menu') ||
              [...pin.querySelectorAll('button')].some(row => {
                const b = row.getBoundingClientRect()
                return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
              })
              frames.push({ ms, under, right: box.right, top: box.top })
            }
            if (frames.length && ms - frames[0].ms >= 600) return
            requestAnimationFrame(sample)
          }
          requestAnimationFrame(sample)
        }, { once: true, passive: true })
        Object.assign(window, { pinFrames: frames })
        return { x, y, left: r.left }
      })
      const cdp = await page.context().newCDPSession(page)
      // With another finger already down, the opener takes the press at landing.
      const rest = { id: 1, x: 2, y: 358 }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rest] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rest, { id: 2, x: point.x, y: point.y }] })
      const pin = page.locator('.home-card-menu[data-pinned]')
      await expect(pin.locator('[data-action="estop"]')).toBeVisible()
      await page.waitForFunction(() => {
        const frames = (window as any).pinFrames
        return frames.length && frames[frames.length - 1].ms - frames[0].ms >= 600
      })
      const frames: { ms: number, under: boolean, right: number, top: number }[] = await page.evaluate(() => (window as any).pinFrames)
      await test.info().attach('landing to first pinned frame and next 600 ms', { body: JSON.stringify(frames), contentType: 'application/json' })
      const pinned = await pin.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--pin-top')))
      if (reserved) expect(pinned).toBeLessThan(frames[0].top)
      else expect(frames[0].top).toBeCloseTo(pinned, 1)
      expect(frames.every(f => !f.under && f.right < point.left && f.top >= (reserved ? 112 : 72))).toBe(true)
      expect(new Set(frames.map(f => f.top)).size).toBe(1)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [rest] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await page.waitForTimeout(600)
      expect(sent).toHaveLength(0)
      expect(printer.called('printer.emergency_stop')).toHaveLength(0)
      await expect(page.getByTestId('stop-notice')).toHaveCount(reserved ? 1 : 0)
      await probe(page, pin, reserved)
    })
  })
}

for (const [width, press] of [[320, 'shortcut'], [320, 'header'], [1280, 'header']] as const) {
  for (const layer of ['search', 'switcher']) {
    test(`${press} press with ${layer} at ${width}px`, async ({ page, open }) => {
      await page.setViewportSize({ width, height: 640 })
      const printer = await lostReply(page, open)
      if (layer === 'search') await page.keyboard.press('Control+k')
      else await page.getByTestId('printer-switch').first().click()
      const panel = page.getByTestId(layer === 'search' ? 'command-bar' : 'find-printer')
      await expect(panel).toBeVisible()
      await settle(page)
      await hit(headerStop(page))
      if (press === 'shortcut') await page.keyboard.press('Control+Shift+E')
      else await headerStop(page).click()
      await expect.poll(() => printer.called('printer.emergency_stop').length).toBeGreaterThan(0)
      await expect(page.getByTestId('stop-try-again')).toBeVisible()
      await expect(panel).toBeHidden()
      await full(page)
      await expect(page.locator('.stop-notice__text')).toContainText("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
      await hit(headerStop(page))
    })
  }
}
