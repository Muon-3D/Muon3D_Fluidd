import type { Locator, Page } from '@playwright/test'
import { expect, test } from '../fixtures'
import { useAppearance } from '../theme'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'
import { threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })

const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [768, 1024], [1280, 800]]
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
  await page.evaluate(async () => {
    const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
    Object.assign(stopState, { phase: 'failed', printerName: 'M1', why: 'unconfirmed', trying: false })
  })
  await expect(page.getByTestId('stop-try-again')).toBeVisible()
  await settle(page)
}

async function keyboard (page: Page) {
  // Keep the layout viewport unchanged, as on a phone with the keyboard up.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: Math.round(innerHeight * 0.58) })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  // A resize during the opening press is applied after its 600 ms interval.
  await page.waitForTimeout(610)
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
    const edge = document.querySelector('.stop-notice')?.getBoundingClientRect().bottom
    return {
      x,
      y,
      edge,
      inside: r.top >= view.offsetTop && r.bottom <= view.offsetTop + view.height &&
        r.left >= view.offsetLeft && r.right <= view.offsetLeft + view.width,
      received: el.contains(top),
      by: top?.closest('[data-tid]')?.getAttribute('data-tid') ?? top?.tagName
    }
  })
  console.log(String(target), JSON.stringify(sample))
  expect.soft(sample, String(target)).toMatchObject({ inside: true, received: true })
}

async function check (page: Page, ...targets: Locator[]) {
  await settle(page)
  for (const el of [...targets, ...actions(page)]) await hit(el)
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
          if (scale === 150) {
            await page.addStyleTag({
              content: `
              html { font-size: 150% !important; }
              .stop-notice { font-size: 22.5px !important; }
              .stop-notice .cbtn, .wf__dialog button, .menu-estop__title, .home-card-menu__label { font-size: 21px !important; }
            `
            })
          }
          await settle(page)
        }

        test('search and notice actions', async ({ page, open }) => {
          await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
          await open('/wifi')
          await prepare(page)
          await notice(page)
          await page.keyboard.press('Control+k')
          const bar = page.getByTestId('command-bar')
          await bar.locator('input').fill('Emergency stop')
          const row = page.getByTestId('command-estop')
          await expect(row).toBeVisible()
          for (const raised of [false, true]) {
            if (raised) await keyboard(page)
            await check(page, headerStop(page), row, bar.getByRole('button', { name: 'Close' }))
            const scroll = await read(page)
            if (width === 320 && scale === 150) expect(scroll).toBeGreaterThan(0)
          }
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
          await check(page, headerStop(page), find)
          const dots = panel.locator('.muon-card__menu').first()
          await dots.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await check(page, headerStop(page), dots)
          await find.focus()
          await keyboard(page)
          await expect.poll(() => panel.evaluate(el => el.getBoundingClientRect().bottom <= window.visualViewport!.height + 1)).toBe(true)
          await find.evaluate(el => el.scrollIntoView({ block: 'nearest', behavior: 'instant' }))
          await check(page, headerStop(page), find)
          await dots.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await check(page, headerStop(page), dots)
        })

        test('dialog', async ({ page, open }) => {
          await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
          await open('/wifi')
          await page.getByTestId('wifi-manual').click()
          const input = page.getByTestId('wifi-manual-name')
          await expect(input).toBeVisible()
          await prepare(page)
          await notice(page)
          const buttons = page.locator('.v-dialog--active .wf__buttons button')
          await expect(buttons).toHaveCount(2)
          await check(page, headerStop(page), input, ...await buttons.all())
          await input.focus()
          await keyboard(page)
          for (const el of [input, ...await buttons.all()]) {
            await el.evaluate(el => el.scrollIntoView({ block: 'nearest', behavior: 'instant' }))
            await check(page, headerStop(page), el)
          }
        })

        test.describe('printers', () => {
          test.use({ signedIn: true })
          for (const view of ['cards', 'list']) {
            test(view, async ({ page }) => {
              await threeNearby(page, view)
              await prepare(page)
              await notice(page)
              const dots = page.locator('.printer-more:visible')
              await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
              await check(page, dots.first())
              await read(page)
              for (const raised of [false, true]) {
                if (raised) await keyboard(page)
                for (const button of [dots.first(), dots.last()]) {
                  await button.evaluate(el => {
                    const r = el.getBoundingClientRect()
                    window.scrollBy({ top: r.y + r.height / 2 - window.visualViewport!.height / 2, behavior: 'instant' })
                  })
                  await check(page, button)
                  await button.click()
                  const row = page.locator('.menuable__content__active:visible [data-action="estop"]')
                  await expect(row).toBeVisible()
                  await check(page, row, button)
                  await page.keyboard.press('Escape')
                  await expect(row).toBeHidden()
                  await settle(page)
                }
              }
            })
          }
        })
      })
    }
  }
}

test.describe('press probe', () => {
  test.use({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })

  test('a held control keeps its place through arrival and resize', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await open('/wifi')
    await page.keyboard.press('Control+k')
    const bar = page.getByTestId('command-bar')
    await bar.locator('input').fill('Emergency stop')
    const close = bar.getByRole('button', { name: 'Close' })
    const row = page.getByTestId('command-estop')
    await expect(row).toBeVisible()
    await settle(page)
    const before = await close.boundingBox()
    await close.hover()
    await page.mouse.down()
    await notice(page)
    await check(page, close, row, headerStop(page))
    expect(await close.boundingBox()).toEqual(before)
    await page.mouse.move(1, 1)
    await page.mouse.up()
    await expect.poll(async () => (await close.boundingBox())!.y).toBeGreaterThan(before!.y)
    await check(page, close, row, headerStop(page))

    const button = page.getByTestId('stop-close')
    const at = await button.boundingBox()
    await button.hover()
    await page.mouse.down()
    await keyboard(page)
    expect(await button.boundingBox()).toEqual(at)
    await page.mouse.move(1, 1)
    await page.mouse.up()
    await expect.poll(async () => (await button.boundingBox())!.y).toBeLessThan(at!.y)
    await check(page, close, row, headerStop(page))
  })
})

test.describe('menu position', () => {
  test.use({ signedIn: true, viewport: { width: 320, height: 568 } })

  test('the open menu returns to its own position when the notice leaves', async ({ page }) => {
    await threeNearby(page, 'cards')
    await notice(page)
    await page.locator('.printer-more:visible').first().click()
    const row = page.locator('.menuable__content__active:visible [data-action="estop"]')
    await expect(row).toBeVisible()
    await check(page, row)
    const edge = await page.getByTestId('stop-notice').evaluate(el => el.getBoundingClientRect().bottom)
    expect((await row.boundingBox())!.y).toBeGreaterThan(edge)
    await page.evaluate(async () => {
      const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
      stopState.phase = 'idle'
    })
    await expect(page.locator('html')).not.toHaveClass(/has-notice/)
    await settle(page)
    await hit(row)
  })
})

test.describe('a finger already down', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })

  async function hold (page: Page, target: Locator, x?: number) {
    await settle(page)
    await hit(target)
    const cdp = await page.context().newCDPSession(page)
    const box = (await target.boundingBox())!
    const point = { x: x ?? box.x + box.width / 2, y: box.y + box.height / 2 }
    expect(await target.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point)).toBe(true)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }

  for (const control of ['ordinary command', 'Close']) {
    test(`lifting on ${control} after arrival presses neither place`, async ({ page, open }) => {
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await open('/wifi')
      await page.keyboard.press('Control+k')
      const bar = page.getByTestId('command-bar')
      const close = bar.getByRole('button', { name: 'Close' })
      const ordinary = control === 'ordinary command'
      await bar.locator('input').fill(ordinary ? 'theme: light' : 'Emergency stop')
      const button = ordinary ? page.getByTestId('command-theme-light') : close
      await expect(button).toBeVisible()
      await page.evaluate(() => {
        const events: string[] = []
        Object.assign(window, { noticeEvents: events })
        for (const type of ['mousedown', 'click']) {
          window.addEventListener(type, () => events.push(type), true)
        }
      })
      // Leave only a line of text above the actions. For the ordinary row,
      // put Try again directly at the landing so a stray mousedown is observable.
      const up = await hold(page, button, ordinary ? 214 : undefined)
      const shown = await button.evaluate(async (el, ordinary) => {
        const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
        const row = document.querySelector('[data-tid="command-estop"]')
        const close = document.querySelector('.command-bar__close')!
        const y = el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2
        const height = ordinary ? y + 34 : Math.ceil(row!.getBoundingClientRect().bottom) + 100
        Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: height })
        const arrival = performance.now()
        Object.assign(stopState, { phase: 'failed', printerName: 'M1', why: 'unconfirmed', trying: false })
        await new Promise(resolve => requestAnimationFrame(resolve))
        const notice = document.querySelector('.stop-notice')!.getBoundingClientRect()
        const retry = document.querySelector('[data-tid="stop-try-again"]')!
        const clear = [close, row].every(e => !e || e.getBoundingClientRect().bottom <= notice.top)
        return {
          arrival,
          clear,
          compact: notice.height < 96 && notice.bottom <= height,
          over: !ordinary || retry.contains(document.elementFromPoint(214, y))
        }
      }, ordinary)
      await up()
      expect(await page.evaluate(() => performance.now()) - shown.arrival).toBeLessThan(600)
      expect(shown).toMatchObject({ compact: true, clear: true, over: true })
      await page.evaluate(() => {
        Reflect.deleteProperty(window.visualViewport!, 'height')
        window.visualViewport!.dispatchEvent(new Event('resize'))
      })
      await page.waitForTimeout(600)
      expect(await page.evaluate(() => (window as any).noticeEvents)).toEqual([])
      expect(printer.called('printer.emergency_stop')).toHaveLength(0)
      await check(page, headerStop(page), close, ordinary ? button : page.getByTestId('command-estop'))
      await close.tap()
      await expect(bar).toBeHidden()
    })
  }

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
    await up()
    await page.waitForTimeout(600)
    expect(printer.called('printer.emergency_stop')).toHaveLength(1)
    await hit(headerStop(page))
  })
})

test.describe('neighbouring printers', () => {
  test.use({ signedIn: true })

  for (const [view, width, height] of [
    ['cards', 320, 568], ['cards', 390, 844], ['cards', 1280, 420], ['cards', 1440, 900], ['list', 1440, 900]
  ] as const) {
    test(`${view} ${width}x${height} leaves every neighbour clear below the notice`, async ({ page, account, hasTouch }) => {
      account.printers = Array.from({ length: 6 }, (_, i) => ({
        id: String(i + 1).repeat(8), name: `M1 ${i + 1}`, online: i % 2 === 0, model: 'M1', state: 'idle', role: i % 3 === 2 ? 'viewer' : 'owner'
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
          await check(page, row, button)
          const before = await row.boundingBox()
          await page.waitForTimeout(600)
          expect(await row.boundingBox()).toEqual(before)
          expect(await row.evaluate(el => {
            const menu = el.closest('.v-menu__content')!.getBoundingClientRect()
            const edge = document.querySelector('.stop-notice')!.getBoundingClientRect().bottom
            const collisions = [...document.querySelectorAll('.printer-more')].filter(other => {
              const r = other.getBoundingClientRect()
              return Math.min(r.right, menu.right) > Math.max(r.left, menu.left) &&
                Math.min(r.bottom, menu.bottom) > Math.max(r.top, menu.top)
            })
            return { clear: menu.top >= edge + 8, collisions: collisions.length }
          })).toEqual({ clear: true, collisions: 0 })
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
})
