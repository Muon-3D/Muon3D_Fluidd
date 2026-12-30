import { appearance, changeNotice, enlarge, lostReply, showNotice } from './notice-helpers'
import type { Locator } from '@playwright/test'
import { expect, test } from '../fixtures'
import { headerStop } from './stop-press'
import { NEARBY, threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })
test.skip(({ isMobile }) => !isMobile, 'phone with the keyboard up')

const sizes = [[568, 160], [667, 188], [740, 180], [844, 195], [932, 215]]

// The bounding box alone misses a clipped row or a notice covering one edge.
async function whole (target: Locator, minimum = 44) {
  await expect.poll(() => target.evaluate((el, min) => {
    const r = el.getBoundingClientRect()
    const view = window.visualViewport!
    const inside = r.left >= view.offsetLeft - 0.5 && r.top >= view.offsetTop - 0.5 &&
      r.right <= view.offsetLeft + view.width + 0.5 && r.bottom <= view.offsetTop + view.height + 0.5
    const hit = [r.top + 1, r.top + r.height / 2, r.bottom - 1]
      .every(y => el.contains(document.elementFromPoint(r.left + r.width / 2, y)))
    return { inside, hit, size: r.width >= min && r.height >= min }
  }, minimum), { message: String(target) }).toEqual({ inside: true, hit: true, size: true })
}

for (const [width, height] of sizes) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test.describe('printers', () => {
      test.use({ signedIn: true })
      for (const view of ['cards', 'list']) {
        test(`${view} takes a tap with and without the previous notice`, async ({ page }) => {
          const { sent } = await threeNearby(page, view)
          const dots = page.locator(`.printer-more[aria-label$=" ${NEARBY[1].name}"]:visible`).first()
          const stop = page.getByRole('menuitem', { name: /^Emergency stop/ })
          const notice = page.getByTestId('stop-notice')
          await expect(notice).toHaveCount(0)
          await dots.tap()
          await whole(stop)
          // With no notice the menu is the live one. At 150% that already runs
          // past the lower edge here, so enlarged it is only asked to take the tap.
          await enlarge(page)
          await stop.tap()
          await expect(notice).toContainText(`${NEARBY[1].name} stopped.`)
          const previous = sent.length
          expect(previous).toBeGreaterThan(0)
          await expect(stop).toBeHidden()
          // Reopen by key while the full notice occupies the short screen.
          await dots.press('Enter')
          await whole(stop)
          await expect(notice).toBeVisible()
          // Check the budget against the rendered row, including the actual list insets.
          const padded = await stop.evaluate(el => {
            const list = getComputedStyle(el.closest('.v-list')!)
            return el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom) +
              parseFloat(list.paddingTop) + parseFloat(list.paddingBottom)
          })
          expect(padded).toBeLessThanOrEqual(111)
          await stop.tap()
          await expect.poll(() => sent.length).toBeGreaterThan(previous)
          expect([...new Set(sent)]).toEqual([NEARBY[1].at])
        })
      }
    })

    test('account menu stays above the previous notice', async ({ page }) => {
      await appearance(page)
      const dots = page.locator('.app-header [data-stop-menu]:visible')
      const panel = page.locator('.menuable__content__active:visible')
      const stop = panel.getByTestId('estop')
      await dots.tap()
      await whole(stop)
      await stop.tap()
      await expect(page.getByTestId('stop-notice')).toBeVisible()
      // The menu stays open for a moment after a stop (close-on-stop.ts), and the notice makes its room between two menus.
      await expect(stop).toBeHidden()
      await enlarge(page)
      await dots.tap()
      await whole(stop)
      await expect(page.getByTestId('stop-notice')).toBeVisible()
      // At an exact fit the previous clearance returns, even with the menu open.
      const bar = (await page.locator('.app-header').boundingBox())!.height
      const fits = bar + 56 + 111
      for (const h of [height, fits - 1, fits]) {
        await page.setViewportSize({ width, height: h })
        await expect.poll(async () => (await panel.boundingBox())?.y).toBe(h < fits ? bar : bar + 56)
        await whole(stop)
      }
    })

    test('search and switcher leave the header stop clear', async ({ page, open }) => {
      await lostReply(page, open)
      const stop = headerStop(page)
      await stop.tap()
      await expect(page.getByTestId('stop-try-again')).toBeVisible()
      await enlarge(page)
      await page.getByTestId('printer-switch').first().tap()
      const find = page.getByTestId('find-printer')
      await whole(find, 1)
      await expect(page.getByTestId('stop-notice')).toBeVisible()
      await whole(stop)
      await page.keyboard.press('Escape')
      await expect(find).toBeHidden()
      await page.keyboard.press('Control+k')
      const input = page.getByTestId('command-bar').locator('input')
      await whole(input, 1)
      await input.fill('Emergency stop')
      const row = page.getByTestId('command-estop')
      await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await whole(row, 38)
      await whole(stop)
      await expect(page.getByTestId('stop-notice')).toBeVisible()
    })
  })
}

test.describe('short screen with a notice', () => {
  test.use({ viewport: { width: 568, height: 208 } })

  test.beforeEach(async ({ page, open }) => {
    await lostReply(page, open)
    await headerStop(page).tap()
    await expect(page.getByTestId('stop-try-again')).toBeVisible()
  })

  test('search stays put as typing adds and removes the stop row', async ({ page }) => {
    const stop = headerStop(page)
    const retry = page.getByTestId('stop-try-again')
    await page.keyboard.press('Control+k')
    const bar = page.getByTestId('command-bar')
    const input = bar.locator('input')
    const row = page.getByTestId('command-estop')
    await expect(input).toBeFocused()
    await expect(row).toHaveCount(0)
    await input.evaluate(async el => {
      await document.fonts.ready
      await Promise.all(el.closest('.v-dialog')!.getAnimations().map(a => a.finished))
    })
    const before = await bar.boundingBox()
    const layer = page.locator('.v-dialog__content').filter({ has: bar })
    for (const query of ['Emergency stop', 'Emergency stopx', 'Emergency stop']) {
      await input.fill(query)
      await expect(row).toHaveCount(query.endsWith('x') ? 0 : 1)
      // The library puts a 1 ms transition on this layer's z-index: the value changes with the next frame.
      if (query.endsWith('x')) await expect.poll(async () => Number(await layer.evaluate(el => getComputedStyle(el).zIndex))).toBeLessThan(10000)
      else await expect(layer).toHaveCSS('z-index', '10001')
      await whole(input, 1)
      await whole(stop)
      await whole(retry, 40)
      expect(await bar.boundingBox()).toEqual(before)
    }
    await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await whole(row, 38)
    await whole(retry, 40)
  })

  test('notice buttons take the press over a printer menu without a stop', async ({ page }) => {
    // Exercise TileActions with its optional entry omitted. Keep Vuetify's
    // inline layer and put the menu across both buttons to force overlap.
    await page.evaluate(async () => {
      const { default: TileActions } = await import(/* @vite-ignore */ ['', 'src', 'components', 'printers', 'TileActions.vue'].join('/'))
      const app = document.querySelector('.muon-shell')!
      const tile = new TileActions({
        parent: (app as any).__vue__,
        propsData: { name: 'M1', actions: [{ id: 'connect', label: 'Connect', icon: '$lan' }] }
      })
      app.append(tile.$mount().$el)
      tile.open = true
    })
    const menu = page.locator('.v-menu__content.menuable__content__active:has([data-action="connect"])')
    await expect(menu).toBeVisible()
    await expect(menu.locator('[data-action="estop"]')).toHaveCount(0)
    await menu.evaluate(el => {
      Object.assign((el as HTMLElement).style, { position: 'fixed', inset: '56px 0 0', maxWidth: 'none' })
    })
    const close = page.getByTestId('stop-close')
    for (const button of [page.getByTestId('stop-try-again'), close]) {
      await expect.poll(() => button.evaluate(el => {
        const r = el.getBoundingClientRect()
        const hits = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return el.contains(hits[0]) && hits.some(hit => hit.matches('.v-menu__content.menuable__content__active'))
      })).toBe(true)
    }
    await close.tap()
    await expect(page.getByTestId('stop-notice')).toHaveCount(0)
  })
})

const longName = 'W'.repeat(40)

async function namedRow (stop: Locator) {
  await expect(stop).toHaveAccessibleName(`Emergency stop, ${longName}`)
  await whole(stop)
  await expect.poll(() => stop.evaluate(el => {
    const menu = el.closest<HTMLElement>('.home-card-menu[data-pinned]') ?? el.closest<HTMLElement>('.v-menu__content')!
    const box = menu.getBoundingClientRect()
    const left = menu.style.getPropertyValue('--pin-left') || menu.style.left
    const pin = menu.style.getPropertyValue('--pin-width')
    const size = getComputedStyle(menu)
    const originalWidth = pin
      ? Math.abs(box.width - parseFloat(pin)) < 1
      : size.minWidth === menu.style.minWidth && (!menu.style.maxWidth || size.maxWidth === menu.style.maxWidth)
    const row = el.getBoundingClientRect()
    const icon = el.querySelector('.stop-octagon')!.getBoundingClientRect()
    const label = el.querySelector('.home-card-menu__label, .menu-estop__title, .stop-menu__title, .acct-menu__title')!
    const text = label.firstChild!
    const range = document.createRange()
    const action = 'Emergency stop'
    const start = text.textContent!.indexOf(action)
    range.setStart(text, start)
    range.setEnd(text, start + action.length)
    const hit = (x: number, y: number) => el.contains(document.elementFromPoint(x, y))
    const clear = (r: DOMRect) => r.width > 0 && r.height > 0 && r.top >= row.top && r.bottom <= row.bottom &&
      r.left >= row.left && r.right <= row.right &&
      [r.left + 1, r.right - 1].every(x => hit(x, r.top + r.height / 2))
    const lines = [...range.getClientRects()]
    return {
      placed: Math.abs(box.left - parseFloat(left)) < 1 && originalWidth,
      edges: [row.left + 6, row.right - 6].every(x => [row.top + 6, row.bottom - 6].every(y => hit(x, y))),
      icon: clear(icon),
      action: lines.length > 0 && lines.every(r => clear(r) && r.bottom <= label.getBoundingClientRect().bottom + 1),
      clamped: getComputedStyle(label).webkitLineClamp === '3',
      enlarged: getComputedStyle(label).fontSize === '21px',
      noSideClip: label.scrollWidth <= label.clientWidth + 1
    }
  })).toEqual({ placed: true, edges: true, icon: true, action: true, clamped: true, enlarged: true, noSideClip: true })
}

for (const [width, height] of [[320, 222], [320, 223], [568, 160], [600, 230], [600, 231]]) {
  test.describe(`40 characters at 150% in ${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test.describe('printers', () => {
      test.use({ signedIn: true })
      for (const view of ['cards', 'list']) {
        test(`${view} keeps the action and octagon whole`, async ({ page }) => {
          const nearby = NEARBY.map((p, i) => i === 1 ? { ...p, name: longName } : p)
          const { sent } = await threeNearby(page, view, nearby)
          await enlarge(page)
          const dots = page.locator(`.printer-more[aria-label$=" ${longName}"]:visible`).first()
          const row = page.getByTestId(view === 'cards' ? 'card-menu-estop' : 'menu-estop')
          // Compare openings with the same clearance. With no notice the live row is unclamped.
          await dots.tap()
          await expect(row).toHaveAccessibleName(`Emergency stop, ${longName}`)
          await expect(row.locator('.home-card-menu__label, .menu-estop__title')).not.toHaveCSS('-webkit-line-clamp', '3')
          await page.keyboard.press('Escape')
          await expect(row).toBeHidden()
          await showNotice(page)
          await dots.press('Enter')
          await namedRow(row)
          const before = await row.boundingBox()
          await page.keyboard.press('Escape')
          await expect(row).toBeHidden()
          await dots.press('Enter')
          await namedRow(row)
          await row.tap()
          await expect.poll(() => sent.length).toBeGreaterThan(0)
          expect([...new Set(sent)]).toEqual([nearby[1].at])
          await expect(row).toBeHidden()
          await dots.press('Enter')
          await namedRow(row)
          await expect(page.getByTestId('stop-notice')).toBeVisible()
          expect(await row.boundingBox()).toEqual(before)
        })
      }
    })

    for (const signedIn of [false, true]) {
      test.describe(signedIn ? 'header menu' : 'account menu', () => {
        test.use({ signedIn })
        test('keeps the action and octagon whole', async ({ page }) => {
          const printer = await appearance(page)
          await page.evaluate(async name => {
            const store = (document.querySelector('.v-application') as any).__vue__.$store
            const { localSession } = await import(/* @vite-ignore */ ['', 'src', 'services/muon-cloud/local-session.ts'].join('/'))
            const { apiUrl, instances } = store.state.config
            for (const entry of [...instances, localSession.instance]) {
              if (entry?.apiUrl === apiUrl) Object.assign(entry, { name, ownName: name })
            }
            store.commit('config/setUiSettings', { general: { instanceName: name } })
          }, longName)
          await enlarge(page)
          const dots = page.locator('.app-header [data-stop-menu]:visible')
          const row = page.locator(signedIn ? '.stop-menu__stop:visible' : '.acct-menu__stop:visible')
          await showNotice(page)
          await dots.tap()
          await namedRow(row)
          const before = await row.boundingBox()
          await row.tap()
          await expect.poll(() => printer.called('printer.emergency_stop').length).toBeGreaterThan(0)
          await expect(row).toBeHidden()
          await dots.tap()
          await namedRow(row)
          await expect(page.getByTestId('stop-notice')).toBeVisible()
          expect(await row.boundingBox()).toEqual(before)
        })
      })
    }
  })
}

for (const layer of ['search', 'switcher']) {
  test.describe(`header stop with ${layer} open`, () => {
    test.use({ viewport: { width: 568, height: 160 } })

    test('shows NOT reached without manual dismissal', async ({ page, open }) => {
      const printer = await lostReply(page, open)
      await enlarge(page)
      if (layer === 'search') {
        await page.keyboard.press('Control+k')
        await page.getByTestId('command-bar').locator('input').fill('Emergency stop')
        await expect(page.getByTestId('command-estop')).toBeVisible()
      } else await page.getByTestId('printer-switch').first().tap()
      const panel = page.getByTestId(layer === 'search' ? 'command-bar' : 'find-printer')
      await expect(panel).toBeVisible()
      await whole(headerStop(page))
      await headerStop(page).tap()
      await expect.poll(() => printer.called('printer.emergency_stop').length).toBeGreaterThan(0)
      const verdict = page.locator('.stop-notice__strip b')
      // A lost reply is normally unconfirmed. Wait for that real verdict, so
      // it can't replace the one supplied here to exercise its visibility.
      await expect(verdict).toHaveText('Not confirmed')
      await changeNotice(page, { phase: 'failed', why: 'unreachable', trying: false })
      await expect(panel).toBeHidden()
      await expect(verdict).toHaveText('NOT reached')
      await whole(verdict, 1)
      await whole(page.getByTestId('stop-try-again'), 40)
    })
  })
}

// The case above looks once the layer is in place. These look all the way through its opening too (KAN-15032).
for (const [width, height] of [[568, 160], [568, 320], [667, 188], [667, 375], [844, 195], [390, 844]]) {
  for (const layer of ['search', 'switcher']) {
    for (const text of [100, 150]) {
      test.describe(`${width}x${height} at ${text}%`, () => {
        test.use({ viewport: { width, height } })

        test(`header stop stays clear while ${layer} opens`, async ({ page, open }) => {
          await lostReply(page, open)
          if (text === 150) await enlarge(page)
          const stop = headerStop(page)
          await whole(stop)
          // Every frame for 600 ms from the press that opens the layer.
          const watched = stop.evaluate(el => new Promise<string[]>(resolve => {
            const covered: string[] = []
            let from: number | undefined
            const begin = () => { from ??= performance.now() }
            window.addEventListener('click', begin, { capture: true, once: true })
            window.addEventListener('keydown', begin, { capture: true, once: true })
            const look = () => {
              const r = el.getBoundingClientRect()
              const x = r.left + r.width / 2
              const y = r.top + r.height / 2
              for (const [px, py] of [[x, r.top + 1], [x, y], [x, r.bottom - 1], [r.left + 1, y], [r.right - 1, y]]) {
                const hit = document.elementFromPoint(px, py)
                if (!el.contains(hit)) {
                  const ms = from === undefined ? -1 : Math.round(performance.now() - from)
                  covered.push(`${ms} ms at ${Math.round(px)},${Math.round(py)}: ${hit?.getAttribute('class')}`)
                }
              }
              if (from !== undefined && performance.now() - from > 600) resolve(covered)
              else requestAnimationFrame(look)
            }
            look()
            document.documentElement.setAttribute('data-stop-watched', '')
          }))
          // The key can be faster than the watching: it is pressed once that runs.
          await expect(page.locator('html[data-stop-watched]')).toHaveCount(1)
          if (layer === 'search') await page.keyboard.press('Control+k')
          else await page.getByTestId('printer-switch').first().tap()
          expect((await watched).slice(0, 5)).toEqual([])
          await expect(page.getByTestId(layer === 'search' ? 'command-bar' : 'find-printer')).toBeVisible()
          await whole(stop)
        })
      })
    }
  }
}
