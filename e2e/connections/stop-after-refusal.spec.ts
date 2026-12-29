import { test, expect, ready } from '../fixtures'
import { HOSTED, hostedControl } from './printer'

test.use({ serviceWorkers: 'block', signedIn: false })

test('KAN-12897 shows a late answer and then who took the stop after a refusal', async ({ page }) => {
  await hostedControl(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await page.clock.install()

  // Only the notice is under test. Neither way contacts a printer.
  const press = await page.evaluateHandle(async () => {
    const { sendStop, useStopRoutes, CANCEL_AFTER_MS } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'emergency-stop.ts'].join('/'))
    const apiUrl = 'http://printer.invalid'
    let answer!: () => void
    let identify!: () => void
    useStopRoutes({
      connected: () => ({ id: null }),
      pagePrinter: () => undefined,
      ways: () => [
        { send: async () => 'refused' },
        { line: true, address: apiUrl, send: () => new Promise(resolve => { answer = () => resolve('stopped') }) }
      ],
      whoIsAt: () => new Promise(resolve => { identify = () => resolve({ who: 'other', id: 'b', name: 'Second' }) })
    })
    sendStop({ id: 'a', apiUrl, name: 'First', store: null })
    return { cancelAfter: CANCEL_AFTER_MS, answer, identify: () => identify() }
  })
  await page.clock.fastForward(await press.evaluate(p => p.cancelAfter))
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('First did not take the stop')
  await press.evaluate(p => p.answer())
  await expect(notice).toContainText('NOT confirmed: sent to printer.invalid')
  await press.evaluate(p => p.identify())
  await expect(notice).toContainText("Second is at First's address now, and it took the stop.")
  await expect(notice).toBeVisible()
})
