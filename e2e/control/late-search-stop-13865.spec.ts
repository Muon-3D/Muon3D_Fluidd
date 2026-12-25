/**
 * KAN-13865: the search has a file of its own. While that is on its way, or has failed, the emergency stop works from the
 * keyboard as ever, and nothing that is typed for the search reaches the page's own keys, which move and pause the printer.
 */
import type { Page, Route } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, type PrinterHandle } from './printer'
import { headerStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const FILE = /\/components\/layout\/late-parts\.ts/
const COMMANDS = ['printer.gcode.script', 'printer.print.pause', 'printer.print.resume', 'printer.print.cancel']
const notice = (page: Page) => page.getByTestId('stop-notice')

/** A running print, and the search's file answered by `answer` from the first byte on. */
async function openWith (page: Page, open: (path: string) => Promise<void>, answer: (route: Route) => unknown): Promise<PrinterHandle> {
  const printer = await usePrinter(page, {}, { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  for (const method of COMMANDS) printer.state.answers[method] = 'ok'
  await page.route(FILE, answer as (route: Route) => Promise<void>)
  await open('/')
  await expect(headerStop(page)).toBeEnabled()
  return printer
}
const sent = (printer: PrinterHandle) => COMMANDS.flatMap(method => printer.called(method))
const never = () => { /* the file stays on its way */ }

for (const [file, answer] of [['on its way', never], ['that failed', (route: Route) => route.abort()]] as const) {
  for (const key of ['Enter', 'Space']) {
    test(`a file ${file}: ${key} on the focused stop stops the printer`, async ({ page, open }) => {
      const printer = await openWith(page, open, answer)
      await headerStop(page).focus()
      await page.keyboard.press('Control+k')
      await page.keyboard.press(key)
      await expect(notice(page)).toContainText('stopped.')
      expect(printer.called('printer.emergency_stop').length).toBeGreaterThan(0)
    })
  }

  test(`a file ${file}: a whole sentence typed for the search does nothing to the printer`, async ({ page, open }) => {
    const printer = await openWith(page, open, answer)
    await page.keyboard.press('Control+k')
    // With Shift for the capitals, as a hand does: `type` leaves it out, and the page's keys are Shift+P and Shift+H.
    for (const letter of 'Cool down PLA, Home and Pause') {
      await page.keyboard.press(letter === ' ' ? 'Space' : letter === letter.toLowerCase() ? letter : `Shift+${letter}`)
      await page.waitForTimeout(120)
    }
    expect(sent(printer)).toEqual([])
    await expect(notice(page)).toHaveCount(0)
    if (answer !== never) await expect(page.getByText("Couldn't load this. Try again.")).toBeVisible()
  })
}

test('with nothing on its way, Shift+P does reach the printer: the check above can see it', async ({ page, open }) => {
  const printer = await openWith(page, open, route => route.continue())
  await page.waitForTimeout(500)
  await page.keyboard.press('Shift+P')
  await expect.poll(() => sent(printer).length).toBeGreaterThan(0)
})
