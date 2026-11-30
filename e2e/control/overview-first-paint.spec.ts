/**
 * Overview: the page is usable before the live M1 (KAN-2013). The stage
 * first shows its picture at the same size; the live M1, its own chunk,
 * mounts in its place later, with no layout jump.
 *
 * The live M1's chunk is held back here until the Overview has taken a click.
 */
import type { Route } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const GPU = process.platform === 'win32'
// A service worker would answer the chunk without the route seeing it.
test.use({ serviceWorkers: 'block', launchOptions: { args: GPU ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [] } })
test.beforeEach(async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed())
  if (!GPU) await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
})

test('the Overview takes clicks with the stage\'s picture up, then the live M1 takes its place', async ({ page, open }) => {
  const held: Route[] = []
  let release = false
  // The dev server's M1Live.vue and the production build's M1Live-<hash>.js.
  await page.context().route(/\/M1Live[.-][^/]*$/, route => (release ? route.continue() : held.push(route)))

  await open('/')
  const stage = page.locator('[data-cell="stage"]')
  const picture = page.getByTestId('m1-placeholder')
  await expect(picture).toBeVisible()
  await expect(picture.locator('img')).toHaveJSProperty('complete', true)
  await expect(page.getByTestId('m1-live')).toHaveCount(0)

  // Interactive while the live M1 has not loaded: Edit mode opens and closes.
  await page.getByTestId('edit-open').click()
  await expect(page.getByTestId('edit-done')).toBeVisible()
  await page.getByTestId('edit-done').click()
  await expect(page.getByTestId('edit-open')).toBeVisible()
  await expect(page.getByTestId('m1-live')).toHaveCount(0)
  await expect(picture).toBeVisible()

  const before = await stage.boundingBox()
  await expect.poll(() => held.length, { timeout: 30_000 }).toBeGreaterThan(0)
  release = true
  for (const route of held.splice(0)) await route.continue()

  await expect(page.getByTestId('m1-live')).toBeVisible({ timeout: 60_000 })
  await expect(picture).toHaveCount(0)
  expect(await stage.boundingBox()).toEqual(before)
})

/** How far apart two screenshots of the same size are: the mean channel difference (0-255) and the share of pixels off by more than 24. */
async function imageDiff (page: import('@playwright/test').Page, a: Buffer, b: Buffer): Promise<{ mean: number, off: number, size: string }> {
  return await page.evaluate(async ([a64, b64]) => {
    const load = async (b64: string) => await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
    const [ia, ib] = await Promise.all([load(a64), load(b64)])
    const w = Math.min(ia.width, ib.width)
    const h = Math.min(ia.height, ib.height)
    const read = (img: ImageBitmap) => {
      const c = new OffscreenCanvas(w, h)
      const x = c.getContext('2d')!
      x.drawImage(img, 0, 0)
      return x.getImageData(0, 0, w, h).data
    }
    const da = read(ia)
    const db = read(ib)
    let sum = 0
    let off = 0
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]))
      sum += d
      if (d > 24) off++
    }
    return { mean: sum / (w * h), off: off / (w * h), size: `${ia.width}x${ia.height} vs ${ib.width}x${ib.height}` }
  }, [a.toString('base64'), b.toString('base64')])
}

test('the picture is the live M1\'s first frame: the swap to the live stage does not jump (KAN-2126)', async ({ page, open }) => {
  test.skip(!GPU, 'the live frame is the GPU\'s; software WebGL draws a different picture')
  test.setTimeout(240_000)
  const held: Route[] = []
  let release = false
  await page.context().route(/\/M1Live[.-][^/]*$/, route => (release ? route.continue() : held.push(route)))
  await open('/')
  // What sits over the stage either way (the badge, the parts' chips) is not the picture.
  await page.addStyleTag({ content: '.m1-parts, .ov-stage__badge { visibility: hidden !important; }' })
  const picture = page.getByTestId('m1-placeholder')
  await expect(picture.getByTestId('m1-frame-one')).toHaveJSProperty('complete', true)
  await expect.poll(() => held.length, { timeout: 30_000 }).toBeGreaterThan(0)
  const before = await picture.screenshot({ animations: 'disabled' })

  release = true
  for (const route of held.splice(0)) await route.continue()
  const live = page.getByTestId('m1-live')
  await expect(live).toHaveAttribute('data-live', 'on', { timeout: 180_000 })
  await expect(live).toHaveAttribute('data-model', 'accurate', { timeout: 60_000 })
  await page.waitForTimeout(3000)
  const after = await live.screenshot({ animations: 'disabled' })

  const diff = await imageDiff(page, before, after)
  console.log(`frame one vs live: ${JSON.stringify(diff)}`)
  expect(diff.mean, diff.size).toBeLessThan(3)
  expect(diff.off, diff.size).toBeLessThan(0.02)
})
