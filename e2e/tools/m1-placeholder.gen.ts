/**
 * Renders the live M1's first frame for the Overview's placeholder (KAN-2126):
 * `npm run m1:placeholder`. Not a test: it writes
 * src/assets/m1/m1-frame1-{wide,tall}-{dark,light}.jpg and m1-frame1.json (with the
 * model's sha256, which src/services/m1-3d/__tests__/frame-one.spec.ts checks).
 *
 * It opens the Overview against the mock printer, as a person would, on the
 * real GPU (the accurate model and its glass draw only there; software WebGL
 * gives a different picture), waits for the live M1 to settle, hides what sits
 * over the stage (the badge, the parts' chips) and captures the stage. Run it
 * on Windows with a GPU after any change to the model or the scene's look.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from '../control/printer'

const ASSETS = resolve(__dirname, '../../src/assets/m1')
const DPR = 2

const SIZES = {
  wide: { width: 1440, height: 900 },
  tall: { width: 390, height: 844 }
} as const

test.use({
  serviceWorkers: 'block',
  deviceScaleFactor: DPR,
  launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }
})

const renders: Record<string, { file: string, width: number, height: number, dpr: number }> = {}

const CASES = Object.entries(SIZES).flatMap(([shape, size]) => (['dark', 'light'] as const).map(theme => ({ name: `${shape}-${theme}`, size, theme })))

for (const { name, size, theme } of CASES) {
  test(`render frame one: ${name}`, async ({ page, open }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: size.width, height: size.height })
    await page.emulateMedia({ colorScheme: theme })
    await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    const stage = page.getByTestId('m1-live')
    await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 180_000 })
    await expect(stage).toHaveAttribute('data-model', 'accurate', { timeout: 60_000 })
    // Settled: the camera eases in and the accessories crossfade; then nothing moves.
    await page.waitForTimeout(3000)
    await page.addStyleTag({ content: '.m1-parts, .ov-stage__badge, .ov-stage__overlay { visibility: hidden !important; }' })
    await page.waitForTimeout(300)
    const box = (await stage.boundingBox())!
    const file = `m1-frame1-${name}.jpg`
    await stage.screenshot({ path: resolve(ASSETS, file), type: 'jpeg', quality: 90, animations: 'disabled' })
    renders[name] = { file, width: Math.round(box.width), height: Math.round(box.height), dpr: DPR }
  })
}

test.afterAll(() => {
  if (Object.keys(renders).length !== CASES.length) return
  const model = createHash('sha256').update(readFileSync(resolve(ASSETS, 'm1-accurate.glb'))).digest('hex')
  const manifest = { model, renders, state: 'PRESETS.idleHomed() (e2e/control/printer.ts), the device theme (Auto) dark and light' }
  writeFileSync(resolve(ASSETS, 'm1-frame1.json'), JSON.stringify(manifest, null, 2) + '\n')
})
