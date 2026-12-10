/**
 * The connection components against storyboard v3 (KAN-9361, 9364; frames 2.16, 2.16a-h,
 * 2.16k-l, 2.19'): each state is drawn alone by e2e/connection-ui/harness.ts, in dark and
 * light, on desktop and phone, and photographed to test-results/connection-ui/.
 *
 * With STORYBOARD_FRAMES set to the docs repo's 60-projects/storyboard-v3/frames folder
 * (it holds dark/ and light/) each shot is also set beside its frame, frame on the left,
 * as <frame>-<theme>-<project>-compare.png. The frames are not in this repo. The comparison
 * is for a person to read: layout, copy and behaviour follow the frame, while greys and
 * backgrounds are Control's own tokens (Jack, 9 Dec), so pixels are not expected to match.
 * There is no phone frame for these screens; the phone run checks the same layout fits 390 px.
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = join(process.cwd(), 'test-results', 'connection-ui')

const FRAMES = process.env.STORYBOARD_FRAMES

interface Shot { frame: string, c: string, state?: string, file?: string, crop: [number, number, number, number], text: string[] }

const SUBMENU_CROP: [number, number, number, number] = [410, 298, 435, 300]
const SHOTS: Shot[] = [
  { frame: '2.16', c: 'submenu', crop: [575, 300, 430, 255], text: ['Connection · Studio M1', "Through Alex's account.", 'Unavailable', 'Pair'] },
  { frame: '2.16a', c: 'submenu', crop: SUBMENU_CROP, text: ['Auto (recommended)', 'Active', 'Standby', 'Available', 'Direct, on this network.'] },
  { frame: '2.16b', c: 'submenu', crop: SUBMENU_CROP, text: ['Reachable now through the relay.'] },
  { frame: '2.16c', c: 'submenu', crop: SUBMENU_CROP, text: ['Sign in to use from anywhere.', 'Sign in'] },
  { frame: '2.16d', c: 'submenu', crop: SUBMENU_CROP, text: ['Link this printer to your account.', 'Link'] },
  { frame: '2.16e', c: 'submenu', crop: SUBMENU_CROP, text: ['Not paired on this device.', 'Pair'] },
  { frame: '2.16f', c: 'submenu', crop: SUBMENU_CROP, text: ['Connecting', 'Waiting', 'Trying Local network…', 'Next, if Local network is down.'] },
  { frame: '2.16g', c: 'submenu', crop: [410, 298, 435, 300], text: ['Lost connection · reconnecting over Local network… 3 s', 'Reconnecting', 'Next', 'Then', 'Retrying for 3 s, then the cloud.'] },
  { frame: '2.16h', c: 'submenu', crop: SUBMENU_CROP, text: ['Off. You chose Bluetooth. Fill this circle to go back to Auto.', 'Held', 'Not used. You chose Bluetooth.'] },
  { frame: '2.16k', c: 'submenu', crop: SUBMENU_CROP, text: ['Pairing', "Choose the printer in Chrome's window."] },
  { frame: '2.16l', c: 'submenu', crop: SUBMENU_CROP, text: ['Connected', 'Paired, straight from this device.'] },
  { frame: '2.19-prime', c: 'notice', file: '2.19-prime', crop: [18, 165, 345, 165], text: ["Bluetooth isn't available in this browser", 'Get the app', 'Close'] }
]

async function show (page: Page, shot: Shot, theme: 'dark' | 'light') {
  await page.goto(`/e2e/connection-ui/harness.html?c=${shot.c}&state=${shot.state ?? shot.frame}&theme=${theme}`)
  const subject = page.getByTestId('subject')
  await expect(subject).toBeVisible()
  return subject
}

async function compare (page: Page, shot: Shot, theme: string, name: string, mine: Buffer) {
  if (!FRAMES) return
  const file = join(FRAMES, theme, `${shot.file ?? shot.frame}.png`)
  if (!existsSync(file)) return
  const [x, y, w, h] = shot.crop
  const frame = readFileSync(file).toString('base64')
  const side = await page.context().newPage()
  await side.setViewportSize({ width: w + 40 + 520, height: Math.max(h, 400) + 20 })
  await side.setContent(`<body style="margin:0;padding:10px;background:#777;display:flex;gap:20px;align-items:flex-start;font:12px sans-serif">
    <div style="width:${w}px;height:${h}px;flex:none;background:url(data:image/png;base64,${frame}) -${x}px -${y}px no-repeat"></div>
    <img src="data:image/png;base64,${mine.toString('base64')}" style="flex:none"></body>`)
  writeFileSync(join(OUT, `${name}-compare.png`), await side.screenshot())
  await side.close()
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
      const mine = await subject.screenshot({ path: join(OUT, `${name}.png`) })
      await compare(page, shot, theme, name, mine)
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
