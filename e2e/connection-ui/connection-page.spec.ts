/**
 * The per-printer Connection page (KAN-9362; frames 2.16j, 2.16k, 2.16l) drawn alone by
 * e2e/connection-ui/harness.ts (?c=connection-page), in dark and light, desktop and phone.
 * The frames for 2.16k and 2.16l show the card menu, which has the same rows; there is no phone frame, so the phone run checks the page fits 390 px.
 * Greys and backgrounds are Control's own tokens (Jack, 9 Dec), so pixels are not expected to match.
 */
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const OUT = join(process.cwd(), 'test-results', 'connection-ui')

const SHOTS: Array<{ frame: string, state: string, text: string[] }> = [
  { frame: '2.16j', state: '2.16a', text: ['Settings', 'Workshop M1', 'Connection', 'How Muon3D Print reaches Workshop M1', 'Pick how Muon3D Print connects.', 'Automatic', 'Recommended', 'Local network', 'Active', 'Cloud', 'Standby', 'Bluetooth', 'Available'] },
  { frame: '2.16k', state: '2.16k', text: ['Pairing', "Choose the printer in Chrome's window."] },
  { frame: '2.16l', state: '2.16l', text: ['Connected', 'Paired, straight from this device.'] }
]

test.beforeAll(() => mkdirSync(OUT, { recursive: true }))

for (const theme of ['dark', 'light'] as const) {
  for (const shot of SHOTS) {
    test(`page ${shot.frame} ${theme}`, async ({ page }, info) => {
      await page.goto(`/e2e/connection-ui/harness.html?c=connection-page&state=${shot.state}&theme=${theme}`)
      const subject = page.getByTestId('subject')
      await expect(subject).toBeVisible()
      for (const text of shot.text) await expect(subject).toContainText(text)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      const name = `page-${shot.frame}-${theme}-${info.project.name}`
      await subject.screenshot({ path: join(OUT, `${name}.png`) })
    })
  }
}

test('pressing a row on the page says so', async ({ page }) => {
  await page.goto('/e2e/connection-ui/harness.html?c=connection-page&state=2.16a&theme=dark')
  await page.getByTestId('connection-action-ble').click()
  await page.getByTestId('connection-prefer-cloud').click()
  const events = await page.evaluate(() => (window as unknown as { events: string[] }).events)
  expect(events).toEqual(['action {"route":"ble","kind":"connect"}', 'prefer "cloud"'])
})
