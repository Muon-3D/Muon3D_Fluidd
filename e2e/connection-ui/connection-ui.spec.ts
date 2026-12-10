/**
 * The connection components against storyboard v3 (KAN-9361, 9364; frames 2.16, 2.16a-h,
 * 2.16k-l, 2.19'): each state is drawn alone by e2e/connection-ui/harness.ts, in dark and
 * light, on desktop and phone, and photographed to test-results/connection-ui/.
 *
 * Layout, copy and behaviour follow the frames, while greys and backgrounds are Control's own
 * tokens (Jack, 9 Dec). This spec never reads the storyboard frames: it photographs only our build.
 * There is no phone frame for these screens; the phone run checks the same layout fits 390 px.
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const OUT = join(process.cwd(), 'test-results', 'connection-ui')

interface Shot { frame: string, c: string, state?: string, text: string[] }

const SHOTS: Shot[] = [
  { frame: '2.16', c: 'submenu', text: ['Connection · Studio M1', "Through Alex's account.", 'Unavailable', 'Pair'] },
  { frame: '2.16a', c: 'submenu', text: ['Auto (recommended)', 'Active', 'Standby', 'Available', 'Direct, on this network.'] },
  { frame: '2.16b', c: 'submenu', text: ['Reachable now through the relay.'] },
  { frame: '2.16c', c: 'submenu', text: ['Sign in to use from anywhere.', 'Sign in'] },
  { frame: '2.16d', c: 'submenu', text: ['Link this printer to your account.', 'Link'] },
  { frame: '2.16e', c: 'submenu', text: ['Not paired on this device.', 'Pair'] },
  { frame: '2.16f', c: 'submenu', text: ['Connecting', 'Waiting', 'Trying Local network…', 'Next, if Local network is down.'] },
  { frame: '2.16g', c: 'submenu', text: ['Lost connection · reconnecting over Local network… 3 s', 'Reconnecting', 'Next', 'Then', 'Retrying for 3 s, then the cloud.'] },
  { frame: '2.16h', c: 'submenu', text: ['Off. You chose Bluetooth. Fill this circle to go back to Auto.', 'Held', 'Not used. You chose Bluetooth.'] },
  { frame: '2.16k', c: 'submenu', text: ['Pairing', "Choose the printer in Chrome's window."] },
  { frame: '2.16l', c: 'submenu', text: ['Connected', 'Paired, straight from this device.'] },
  { frame: '2.19-prime', c: 'notice', text: ["Bluetooth isn't available in this browser", 'Get the app', 'Close'] }
]

async function show (page: Page, shot: Shot, theme: 'dark' | 'light') {
  await page.goto(`/e2e/connection-ui/harness.html?c=${shot.c}&state=${shot.state ?? shot.frame}&theme=${theme}`)
  const subject = page.getByTestId('subject')
  await expect(subject).toBeVisible()
  return subject
}

test.beforeAll(() => mkdirSync(OUT, { recursive: true }))

for (const theme of ['dark', 'light'] as const) {
  for (const shot of SHOTS) {
    test(`${shot.frame} ${theme}`, async ({ page }, info) => {
      const subject = await show(page, shot, theme)
      for (const text of shot.text) await expect(subject).toContainText(text)
      // The layout fits the viewport (the phone is 390 px wide and has no frame of its own).
      const box = (await subject.boundingBox())!
      const view = page.viewportSize()!
      expect(box.x + box.width).toBeLessThanOrEqual(view.width + 1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      const name = `${shot.frame}-${theme}-${info.project.name}`
      await subject.screenshot({ path: join(OUT, `${name}.png`) })
    })
  }
}

test('pressing a row says so and changes nothing', async ({ page }) => {
  await show(page, SHOTS[1], 'dark')
  await page.getByTestId('connection-action-cloud').click()
  await page.getByTestId('connection-prefer-ble').click()
  await page.getByTestId('connection-prefer-auto').click()
  const events = await page.evaluate(() => (window as unknown as { events: string[] }).events)
  expect(events).toEqual([
    'action {"route":"cloud","kind":"connect"}',
    'prefer "ble"',
    'prefer "auto"'
  ])
  await expect(page.getByTestId('connection-prefer-auto')).toHaveAttribute('aria-checked', 'true')
})

test('the notice says Get the app and Close, and Escape closes', async ({ page }) => {
  await show(page, SHOTS[SHOTS.length - 1], 'dark')
  await page.getByTestId('bluetooth-unavailable-get-app').click()
  await page.getByTestId('bluetooth-unavailable-close').click()
  await page.getByTestId('bluetooth-unavailable-close').press('Escape')
  const events = await page.evaluate(() => (window as unknown as { events: string[] }).events)
  expect(events).toEqual(['get-app null', 'close null', 'close null'])
})

test('rows reach with the keyboard and show a focus ring', async ({ page }) => {
  await show(page, SHOTS[1], 'dark')
  await page.getByTestId('connection-prefer-auto').focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('connection-action-cloud')).toBeFocused()
})
