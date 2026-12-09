/**
 * The per-printer Connection page (KAN-9362; frames 2.16j, 2.16k, 2.16l) drawn alone by
 * e2e/connection-ui/harness.ts (?c=connection-page), in dark and light, desktop and phone.
 * Set beside the frame when STORYBOARD_FRAMES points at the docs repo's storyboard-v3/frames
 * folder (see connection-ui.spec.ts). The frames for 2.16k and 2.16l show the card menu, which
 * has the same rows; there is no phone frame, so the phone run checks the page fits 390 px.
 * Greys and backgrounds are Control's own tokens (Jack, 9 Dec), so pixels are not expected to match.
 */
import { expect, test } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = join(process.cwd(), 'test-results', 'connection-ui')
const FRAMES = process.env.STORYBOARD_FRAMES

const SHOTS: Array<{ frame: string, state: string, crop: [number, number, number, number], text: string[] }> = [
  { frame: '2.16j', state: '2.16a', crop: [285, 135, 490, 380], text: ['Settings', 'Workshop M1', 'Connection', 'How Control reaches Workshop M1', 'Pick how Control connects.', 'Automatic', 'Recommended', 'Local network', 'Active', 'Muon3D Cloud', 'Standby', 'Bluetooth', 'Available'] },
  { frame: '2.16k', state: '2.16k', crop: [410, 298, 435, 300], text: ['Pairing', "Choose the printer in Chrome's window."] },
  { frame: '2.16l', state: '2.16l', crop: [410, 298, 435, 300], text: ['Connected', 'Paired, straight from this device.'] }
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
      const mine = await subject.screenshot({ path: join(OUT, `${name}.png`) })
      const file = FRAMES ? join(FRAMES, theme, `${shot.frame}.png`) : ''
      if (file && existsSync(file)) {
        const [x, y, w, h] = shot.crop
        const side = await page.context().newPage()
        await side.setViewportSize({ width: w + 40 + 540, height: Math.max(h, 420) + 20 })
        await side.setContent(`<body style="margin:0;padding:10px;background:#777;display:flex;gap:20px;align-items:flex-start">
          <div style="width:${w}px;height:${h}px;flex:none;background:url(data:image/png;base64,${readFileSync(file).toString('base64')}) -${x}px -${y}px no-repeat"></div>
          <img src="data:image/png;base64,${mine.toString('base64')}" style="flex:none"></body>`)
        writeFileSync(join(OUT, `${name}-compare.png`), await side.screenshot())
        await side.close()
      }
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
