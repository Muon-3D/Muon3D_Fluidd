import type { Locator } from '@playwright/test'
import { expect, test } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'

test.skip(({ isMobile }) => !isMobile, 'phone with the keyboard closing')

async function onTop (target: Locator) {
  await expect.poll(() => target.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  }), { message: String(target) }).toBe(true)
}

for (const [width, height, keyboardUp] of [[390, 844, 384], [844, 390, 114]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test('the restart question stays between the bars when only the visual viewport resizes', async ({ page, open }) => {
      await usePrinter(page, {
        ...PRESETS.idleHomed(),
        idle_timeout: { state: 'Printing' },
        print_stats: { state: 'printing', filename: 'M1_bracket.gcode', message: '' },
        virtual_sdcard: { is_active: true, progress: 0.44, file_path: 'M1_bracket.gcode' }
      })
      await page.addInitScript(short => {
        const view = window.visualViewport!
        const original = Object.getOwnPropertyDescriptor(window, 'innerHeight')!
        window.addEventListener('keyboard-open', () => {
          Object.defineProperty(window, 'innerHeight', { configurable: true, value: short })
          Object.defineProperty(view, 'height', { configurable: true, value: short })
        })
        window.addEventListener('keyboard-close', () => {
          Object.defineProperty(window, 'innerHeight', original)
          Reflect.deleteProperty(view, 'height')
          view.dispatchEvent(new Event('resize'))
        })
      }, keyboardUp)

      await open('/console')
      await page.getByTestId('console-input').fill('RESTART')
      await page.evaluate(() => window.dispatchEvent(new Event('keyboard-open')))
      await page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true }).click()
      await expect(page).toHaveURL(/\/system$/)
      const question = page.getByTestId('system-question')
      await expect(question).toContainText('M1_bracket stops at 44%')
      const cancel = page.getByTestId('system-question-no')
      await expect(cancel).toBeFocused()
      await onTop(headerStop(page))
      if (width === 390) await expect(page.locator('.app-tab-bar__tabs')).toBeVisible()
      await question.evaluate(el => {
        // Reproduce the browser moving the page as it releases the input, without a touch or wheel.
        window.scrollBy({ top: el.getBoundingClientRect().top, behavior: 'instant' })
        window.dispatchEvent(new Event('keyboard-close'))
      })

      /** Whole between the bars, or as far as it fits: from its start, with the answers in sight. */
      const whole = () => expect.poll(() => question.evaluate(el => {
        const header = document.querySelector('.app-header')!.getBoundingClientRect()
        const tabs = document.querySelector('.app-tab-bar__tabs')?.getBoundingClientRect()
        const bottom = tabs?.height ? tabs.top : document.documentElement.clientHeight
        const r = el.getBoundingClientRect()
        const tall = r.height > bottom - header.bottom - 16
        return r.top >= header.bottom - 1 && (tall ? r.top <= header.bottom + 10 : r.bottom <= bottom + 1)
      })).toBe(true)
      await expect(page.getByTestId('system-question-yes')).toHaveAttribute('aria-disabled', 'false')
      await whole()
      // Rows above it that come late push it down, and nothing says so.
      await question.evaluate(el => { el.insertAdjacentHTML('beforebegin', '<div data-late style="height:300px"></div>') })
      await whole()
      await page.evaluate(() => document.querySelector('[data-late]')!.remove())
      // Turned, and back, and again.
      for (const turned of [true, false, true, false]) {
        await page.setViewportSize(turned ? { width: height, height: width } : { width, height })
        await whole()
        await onTop(headerStop(page))
        await onTop(cancel)
      }
      await expect(page.getByTestId('system-question-yes')).toHaveAttribute('aria-disabled', 'false')
      await expect(cancel).toBeFocused()
      for (const answer of [cancel, page.getByTestId('system-question-yes')]) {
        expect(await answer.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
        await onTop(answer)
      }
      await onTop(headerStop(page))
    })
  })
}
