/**
 * Overview: the default layout, Edit mode and the Add widget catalogue.
 *
 * Layouts are kept per person and printer in the browser (and the printer's
 * settings), so each test starts from a fresh browser context.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

/**
 * The photoreal M1 in software WebGL (SwiftShader) costs seconds a frame and
 * stalls the page, so clicks never see a stable element. On Windows the
 * browser draws on the real GPU; elsewhere (Linux CI, no GPU) the stage uses
 * the simple model, as in overview-parts.spec.ts.
 */
const GPU = process.platform === 'win32'
test.use({ launchOptions: { args: GPU ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [] } })
test.beforeEach(async ({ page }) => {
  // An idle printer: the mid-print mock keeps the stage drawing a live toolpath every frame, which on a CI runner
  // without a GPU leaves the page too busy to take a click (the layout is the same either way).
  await usePrinter(page, PRESETS.idleHomed())
  if (!GPU) await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
})

const cell = (page: Page, id: string) => page.locator(`[data-cell="${id}"]`)
const ids = async (page: Page) => page.locator('[data-cell]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.cell))
const box = async (l: Locator) => {
  const b = await l.boundingBox()
  if (!b) throw new Error('not on screen')
  return b
}

/** The tiles' glide to a new size has finished: a box read before that is where the tile was passing, not where it is. */
const glided = async (page: Page) => page.evaluate(() => Promise.all([...document.querySelectorAll('[data-cell]')].flatMap(e => e.getAnimations()).map(a => a.finished)))

async function edit (page: Page) {
  await page.getByTestId('edit-open').click()
  await expect(page.getByTestId('edit-done')).toBeVisible()
}

test('the default layout: the printer left and wider, job and filament stacked on the right, then four tiles', async ({ page, open, isMobile }) => {
  await open('/')
  await expect(page.getByTestId('overview-page')).toBeVisible()
  expect(await ids(page)).toEqual(['stage', 'job', 'filament', 'hotend', 'bed', 'mode', 'trackpad', 'jog', 'position', 'macros', 'graph'])
  // Off by default, found in Add widget.
  for (const id of ['zoffset', 'camera', 'bedmesh', 'console', 'system', 'care', 'library']) await expect(cell(page, id)).toHaveCount(0)
  if (isMobile) return
  const stage = await box(cell(page, 'stage'))
  const job = await box(cell(page, 'job'))
  const filament = await box(cell(page, 'filament'))
  expect(stage.x).toBeLessThan(job.x)
  expect(stage.width).toBeGreaterThan(job.width * 1.5)
  expect(Math.abs(job.x - filament.x)).toBeLessThan(2)
  expect(filament.y).toBeGreaterThan(job.y)
  const row = await Promise.all(['hotend', 'bed', 'mode'].map(id => box(cell(page, id))))
  for (const b of row) expect(Math.abs(b.y - row[0].y)).toBeLessThan(2)
  expect(row[0].y).toBeGreaterThan(stage.y + stage.height - 2)
  // The Movement trackpad, then Jog and Position as their own widgets.
  await expect(page.locator('[data-tile="trackpad"]')).toBeVisible()
  await expect(page.locator('[data-tile="jog"]')).toBeVisible()
  await expect(page.locator('[data-tile="position"]')).toBeVisible()
})

test('Add widget lists the catalogue by category with the sizes each offers, and adds one', async ({ page, open }) => {
  await open('/')
  await edit(page)
  await page.getByTestId('widget-sheet-open').click()
  await expect(page.getByTestId('widget-sheet')).toBeVisible()
  // KAN-1959: no "Add to Overview" and no "On": a plain + when hidden, − when on the page.
  await expect(page.getByTestId('widget-sheet').getByText('Add to Overview')).toHaveCount(0)
  await expect(page.getByTestId('widget-sheet').getByText('On', { exact: true })).toHaveCount(0)
  await expect(page.getByTestId('widget-remove-job')).toHaveText('−')
  await expect(page.getByTestId('widget-add-job')).toHaveCount(0)
  // The 3D printer has no S.
  await expect(page.getByTestId('widget-size-stage-S')).toHaveCount(0)
  await page.getByTestId('widget-search').fill('cam')
  await expect(page.getByTestId('widget-card-camera')).toBeVisible()
  await expect(page.getByTestId('widget-card-jog')).toHaveCount(0)
  await page.getByTestId('widget-size-camera-M').click()
  await expect(page.getByTestId('widget-add-camera')).toHaveText('+')
  await page.getByTestId('widget-add-camera').click()
  // The sheet stays open and the row now offers −.
  await expect(page.getByTestId('widget-remove-camera')).toBeVisible()
  await page.getByTestId('widget-sheet-close').click()
  await expect(page.getByTestId('widget-sheet')).toHaveCount(0)
  await expect(cell(page, 'camera')).toBeVisible()
  expect((await ids(page)).slice(-1)).toEqual(['camera'])
  await expect(cell(page, 'camera')).toHaveAttribute('style', /--span: 6/)
})

test('a widget can be removed, and comes back from Add widget', async ({ page, open }) => {
  await open('/')
  await edit(page)
  await cell(page, 'bed').getByTestId('tile-remove').click()
  await expect(cell(page, 'bed')).toHaveCount(0)
  await page.getByTestId('widget-sheet-open').click()
  await expect(page.getByTestId('widget-add-bed')).toBeVisible()
  await page.getByTestId('widget-add-bed').click()
  await expect(cell(page, 'bed')).toBeVisible()
  // And − in the sheet takes it off again.
  await page.getByTestId('widget-remove-bed').click()
  await expect(cell(page, 'bed')).toHaveCount(0)
  await expect(page.getByTestId('widget-add-bed')).toBeVisible()
})

test('a size that does not exist snaps to the nearest one the widget offers', async ({ page, open, isMobile }) => {
  test.skip(isMobile, 'Tiles cannot be resized below 1100 px; the sheet picks the size there.')
  await open('/')
  await edit(page)
  const grip = cell(page, 'hotend').getByTestId('tile-grip')
  const span = async () => (await cell(page, 'hotend').getAttribute('style'))?.match(/--span: (\d+)/)?.[1]
  expect(await span()).toBe('3')
  // The arrows step through S and M only.
  await grip.focus()
  await grip.press('Shift+ArrowRight')
  expect(await span()).toBe('6')
  await grip.press('Shift+ArrowRight')
  expect(await span()).toBe('6')
  // Dragging the corner to about 4 columns lands on S (3), not on 4. Measured once the tile has sprung to its size.
  await glided(page)
  await cell(page, 'hotend').evaluate(e => e.scrollIntoView({ block: 'center' }))
  const handle = cell(page, 'hotend').getByTestId('tile-resize')
  const hb = await box(handle)
  const column = (await box(page.getByTestId('overview-grid'))).width / 12
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
  await page.mouse.down()
  await page.mouse.move(hb.x + hb.width / 2 - column * 2, hb.y + hb.height / 2, { steps: 6 })
  await page.mouse.up()
  expect(await span()).toBe('3')
  // The printer view has no small size: asking for one gives its M.
  const stageGrip = cell(page, 'stage').getByTestId('tile-grip')
  await stageGrip.focus()
  await stageGrip.press('Shift+ArrowLeft')
  await expect(cell(page, 'stage')).toHaveAttribute('style', /--span: 8/)
  await expect(cell(page, 'stage')).toHaveAttribute('style', /--rows: 2/)
})

test('the layout persists after a reload, and Reset brings the default back', async ({ page, open }) => {
  await open('/')
  await edit(page)
  await cell(page, 'position').getByTestId('tile-remove').click()
  await page.getByTestId('widget-sheet-open').click()
  await page.getByTestId('widget-add-camera').click()
  await page.getByTestId('widget-sheet-close').click()
  await page.getByTestId('edit-done').click()
  await expect(page.getByTestId('edit-open')).toBeVisible()
  const after = await ids(page)
  expect(after).not.toContain('position')
  expect(after.slice(-1)).toEqual(['camera'])
  await page.reload()
  await expect(page.getByTestId('overview-page')).toBeVisible()
  expect(await ids(page)).toEqual(after)
  await edit(page)
  await page.getByTestId('edit-reset').click()
  await page.getByTestId('edit-done').click()
  expect(await ids(page)).toEqual(['stage', 'job', 'filament', 'hotend', 'bed', 'mode', 'trackpad', 'jog', 'position', 'macros', 'graph'])
})

test('the phone layout: one column, small widgets two to a row, the Add widget sheet from the bottom', async ({ page, open, isMobile }) => {
  test.skip(!isMobile, 'Phone only.')
  await open('/')
  const stage = await box(cell(page, 'stage'))
  const hotend = await box(cell(page, 'hotend'))
  const bed = await box(cell(page, 'bed'))
  expect(Math.abs(hotend.y - bed.y)).toBeLessThan(2)
  expect(hotend.width).toBeLessThan(stage.width * 0.6)
  expect(bed.x).toBeGreaterThan(hotend.x)
  const job = await box(cell(page, 'job'))
  expect(job.width).toBeGreaterThan(stage.width * 0.9)
  await edit(page)
  await expect(page.getByTestId('tile-resize')).toHaveCount(0)
  await page.getByTestId('widget-sheet-open').click()
  const sheet = await box(page.getByTestId('widget-sheet').locator('.overview__sheet-card'))
  const viewport = page.viewportSize()!
  // Anchored to the bottom, and clear of the tab bar so its buttons can be pressed.
  const tabs = await box(page.getByRole('navigation', { name: 'Pages' }))
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(tabs.y + 1)
  expect(sheet.y + sheet.height).toBeGreaterThan(tabs.y - 40)
  expect(sheet.width).toBeGreaterThan(viewport.width * 0.95)
  await page.getByTestId('widget-add-care').click()
  await expect(cell(page, 'care')).toBeVisible()
})

test('the Overview jog Home button sends a full G28, never G28 X Y', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  await page.locator('[data-tile="jog"] [data-jog="home"]').click()
  await expect.poll(() => printer.gcode).toEqual(['G28'])
})

test('Home on the size-L Jog and Position tiles sends a full G28 too (KAN-1963)', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  await edit(page)
  // Put both back at size L through Add widget (works on the desktop grid and on a phone alike).
  for (const id of ['jog', 'position']) {
    await cell(page, id).getByTestId('tile-remove').click()
    await page.getByTestId('widget-sheet-open').click()
    await page.getByTestId(`widget-size-${id}-L`).click()
    await page.getByTestId(`widget-add-${id}`).click()
    await expect(cell(page, id)).toBeVisible()
  }
  await page.getByTestId('edit-done').click()
  const jog = page.locator('[data-tile="jog"]')
  const pos = page.locator('[data-tile="position"]')
  await expect(jog.getByTestId('jog-homes')).toBeVisible()
  await expect(pos.getByTestId('position-homes')).toBeVisible()
  await expect(page.getByRole('button', { name: /Home X ?Y/i })).toHaveCount(0)
  await jog.getByTestId('jog-homes').getByRole('button', { name: 'Home all' }).click()
  await expect.poll(() => printer.gcode).toEqual(['G28'])
  await pos.getByTestId('position-homes').getByRole('button', { name: 'Home all' }).click()
  await expect.poll(() => printer.gcode).toEqual(['G28', 'G28'])
})
