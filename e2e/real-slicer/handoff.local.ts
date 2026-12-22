import { readFileSync, existsSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'

const repo = resolve(process.env.SLICER_REPO ?? '../muon3d-slicer')
const dist = resolve(process.env.REAL_SLICER_DIR ?? `${repo}/data/printer/slicer`)
test.use({ webgl: true, serviceWorkers: 'block' })
test.skip(!existsSync(`${dist}/embed.html`), 'Build the printer copy in muon3d-slicer: node scripts/build-printer.mjs')

for (const how of ['picker', 'drop'] as const) {
  for (const extension of ['stl', '3mf'] as const) {
    test(`${how} ${extension}: real slicer receives the model on its plate`, async ({ page, open }, info) => {
      const { createMockM1, AFTER_SETUP_DATABASE } = await import(pathToFileURL(`${repo}/e2e/fixtures/mockM1.mjs`).href)
      const printer = createMockM1({ identity: { name: 'Boxwood', suffix: '367a' }, database: AFTER_SETUP_DATABASE, corsDomains: [new URL(info.project.use.baseURL!).origin] })
      const origin = await printer.listen()
      await page.route('**/config.json', async route => {
        const response = await route.fetch()
        const config = await response.json()
        config.endpoints = [origin]
        await route.fulfill({ response, json: config })
      })
      try {
        await page.route('**/slicer/**', async route => {
          if (!new URL(route.request().url()).pathname.startsWith('/slicer/')) return route.fallback()
          const file = resolve(dist, decodeURIComponent(new URL(route.request().url()).pathname.slice('/slicer/'.length)))
          if (!file.startsWith(dist + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'Not found' })
          await route.fulfill({ path: file, headers: { 'Cross-Origin-Resource-Policy': 'same-origin' } })
        })
        const posts: string[] = []
        page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/server/files/upload')) posts.push(request.url()) })
        const file = extension === 'stl' ? `${repo}/e2e/fixtures/cube20.stl` : `${repo}/web/src/project/fixtures/orca-2.5-cubes-sliced.3mf`
        const buffer = readFileSync(file)
        const name = `handoff.${extension}`
        await open('/jobs')
        if (how === 'picker') {
          await expect(page.getByTestId('jobs-upload-input')).toBeAttached({ timeout: 20_000 })
          await page.getByTestId('jobs-upload-input').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })
        } else {
          await page.evaluate(({ bytes, name }) => {
            const file = new File([new Uint8Array(bytes)], name)
            for (const type of ['dragenter', 'drop']) {
              const event = new DragEvent(type, { bubbles: true, cancelable: true })
              Object.defineProperty(event, 'dataTransfer', { value: { items: [], files: [file], types: ['Files'], dropEffect: 'none' } })
              window.dispatchEvent(event)
            }
          }, { bytes: [...buffer], name })
        }
        await page.getByTestId('job-ready').getByTestId('job-ready-open-slice').click({ timeout: 20_000 })
        const frame = page.frameLocator('iframe[title="Muon3D Slicer"]')
        await expect(frame.locator('#ws-outline-chip')).toContainText(extension === 'stl' ? '1 object' : '3 objects', { timeout: 30_000 })
        await expect(frame.locator('canvas').first()).toBeVisible()
        expect(posts).toEqual([])
        await page.screenshot({ path: info.outputPath(`${how}-${extension}-plate.png`) })
        if (how === 'picker' && extension === 'stl') {
          const primary = frame.locator('.ws-inspector .ws-primary__go').first()
          const label = frame.locator('.ws-inspector .ws-primary__label').first()
          const deadline = Date.now() + 120_000
          for (let clicked = ''; ;) {
            const text = (await label.textContent())?.trim() ?? ''
            if (/^Print on Boxwood/.test(text) && await primary.getAttribute('aria-disabled') !== 'true') break
            if (Date.now() > deadline) throw new Error(`Slicer did not become printable: ${text}`)
            if (/^Slice/.test(text) && text !== clicked && await primary.getAttribute('aria-disabled') !== 'true') {
              clicked = text
              await primary.click()
            }
            await page.waitForTimeout(250)
          }
          await primary.click()
          const dialog = page.getByTestId('slicer-confirm')
          await expect(dialog).toBeVisible()
          const all = dialog.getByTestId('preprint-all')
          if (await all.count()) await all.click()
          await dialog.locator('[data-test="slicer-confirm-print"]').click()
          await expect.poll(() => printer.events.filter((event: any) => event.kind === 'start').length, { timeout: 90_000 }).toBe(1)
          const upload = printer.events.find((event: any) => event.kind === 'upload' && event.status === 201)
          expect(upload).toBeTruthy()
          expect(printer.events.find((event: any) => event.kind === 'start').filename).toBe(upload.path)
        }
      } finally {
        await printer.close()
      }
    })
  }
}

/**
 * What this printer says is loaded, which the M1 mock doesn't keep: laid over
 * Klipper's answers on the page's websocket, and over the query the slicer
 * makes through Control.
 */
async function sayLoaded (page: Page, origin: string, variables: Record<string, unknown>) {
  const save_variables = { variables }
  await page.routeWebSocket(new RegExp(`^${origin.replace(/^http/, 'ws')}/websocket`), (ws) => {
    const server = ws.connectToServer()
    ws.onMessage(message => server.send(message))
    server.onMessage((message) => {
      const data = JSON.parse(String(message))
      if (data.result?.objects && !data.result.objects.includes('save_variables')) data.result.objects.push('save_variables')
      if (data.result?.status) data.result.status.save_variables = save_variables
      ws.send(JSON.stringify(data))
    })
  })
  await page.route(`${origin}/printer/objects/query**`, async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.result?.status) json.result.status.save_variables = save_variables
    await route.fulfill({ response, json })
  })
}

/** What each printer says is loaded, and what the check before the print then says of a PETG file. */
const CASES = [
  { width: 1440, height: 900, says: { muon_material: 'PLA' }, starts: 'PLA', loaded: 'PLA', check: "Doesn't match" },
  // PETG was picked in the slicer's drawer: that says what a file is for, not what is in the printer.
  { width: 390, height: 844, says: { muon_filament: { v: 1, loaded: true, material: 'PETG', colour: null, name: null, source: 'file' } }, starts: 'PETG', loaded: null, check: 'Check by eye' }
]

for (const { width, height, says, starts: startsOn, loaded, check } of CASES) {
  test(`Auto slice at ${width}: the filament chosen in Control, sliced by the real slicer, printed only from its own press and the usual checks`, async ({ page, open }, info) => {
    await page.setViewportSize({ width, height })
    const { createMockM1, AFTER_SETUP_DATABASE } = await import(pathToFileURL(`${repo}/e2e/fixtures/mockM1.mjs`).href)
    const printer = createMockM1({ identity: { name: 'Boxwood', suffix: '367a' }, database: AFTER_SETUP_DATABASE, corsDomains: [new URL(info.project.use.baseURL!).origin] })
    const origin = await printer.listen()
    const starts = () => printer.events.filter((event: any) => event.kind === 'start')
    try {
      await sayLoaded(page, origin, says)
      await page.route('**/config.json', async route => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...await response.json(), endpoints: [origin] } })
      })
      await page.route('**/slicer/**', async route => {
        const path = new URL(route.request().url()).pathname
        if (!path.startsWith('/slicer/')) return route.fallback()
        const file = resolve(dist, decodeURIComponent(path.slice('/slicer/'.length)))
        if (!file.startsWith(dist + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'Not found' })
        await route.fulfill({ path: file, headers: { 'Cross-Origin-Resource-Policy': 'same-origin' } })
      })
      await open('/jobs')
      await expect(page.getByTestId('jobs-upload-input')).toBeAttached({ timeout: 20_000 })
      await page.getByTestId('jobs-upload-input').setInputFiles({ name: 'bracket.stl', mimeType: 'application/octet-stream', buffer: readFileSync(`${repo}/e2e/fixtures/cube20.stl`) })
      const card = page.getByTestId('job-ready')
      await expect(card.getByRole('radio', { checked: true })).toHaveValue(startsOn)
      await expect(card.getByTestId('job-ready-auto')).toBeEnabled({ timeout: 30_000 })
      await page.screenshot({ path: info.outputPath('1-choose.png') })
      await card.getByTestId('filament-PETG').click()
      await expect(card.getByTestId('job-ready-not-loaded')).toHaveCount(loaded ? 1 : 0)
      await page.screenshot({ path: info.outputPath('2-petg.png') })
      await card.getByTestId('job-ready-auto').click()

      const frame = page.frameLocator('iframe[title="Muon3D Slicer"]')
      const run = frame.locator('.ws-auto__run')
      await expect(run).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: info.outputPath('3-slicing.png') })
      await expect(run).toHaveAttribute('data-outcome', 'done', { timeout: 120_000 })
      // Whatever the printer says is loaded, the plate stays on what was chosen here.
      await expect(frame.locator('body')).toContainText('Generic PETG')
      await expect(frame.locator('.ws-estimate')).toContainText(/\d+ ?m.*\d g/)
      await page.waitForTimeout(1500)
      await page.screenshot({ path: info.outputPath('4-done.png') })
      // It is sliced, and nothing has been sent or started.
      expect(printer.events.filter((event: any) => event.kind === 'upload')).toEqual([])
      expect(starts()).toEqual([])

      const print = frame.locator('.ws-primary__go').first()
      await expect(print).toHaveAccessibleName(/^Print/, { timeout: 30_000 })
      await print.click()
      const dialog = page.getByTestId('slicer-confirm')
      await expect(dialog).toBeVisible({ timeout: 60_000 })
      if (loaded) await expect(dialog.locator('[data-test="slicer-confirm-loaded"]')).toContainText(loaded)
      else await expect(dialog.locator('[data-test="slicer-confirm-loaded"]')).toHaveCount(0)
      await expect(dialog.getByTestId('preprint-material-wants')).toContainText('PETG', { timeout: 15_000 })
      await expect(dialog.getByTestId('preprint-material-match')).toContainText(check)
      await expect(dialog.locator('[data-test="slicer-confirm-print"]')).toBeDisabled()
      await page.waitForTimeout(600)
      await page.screenshot({ path: info.outputPath('5-checks.png') })
      expect(starts()).toEqual([])
      await dialog.getByTestId('preprint-all').click()
      await dialog.locator('[data-test="slicer-confirm-print"]').click()
      await expect.poll(() => starts().length, { timeout: 90_000 }).toBe(1)
      const upload = printer.events.find((event: any) => event.kind === 'upload' && event.status === 201)
      expect(starts()[0].filename).toBe(upload.path)
    } finally {
      await printer.close()
    }
  })
}
