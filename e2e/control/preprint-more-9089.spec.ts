/**
 * Pre-print checklist on the three remaining print starts (KAN-9089, R-152):
 * the Library "Print on…" dialog, the Library print hand-off page and a
 * foreign printer's Jobs page. Each shows the same three-item checklist,
 * keeps Start off until all three are ticked, sends the print only after
 * Start, and sends nothing on Cancel. Where the file's material is not known
 * the material row says "Check by eye" and never blocks.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { ownItem } from '../fakes/models'
import { overlay, PRESETS, usePrinter } from './printer'
import { slugForAddress } from '../../src/services/printer-pages/slug'
import { answerStartCheck } from '../start-check'

const API = `http://localhost:${MOCK_PORT}`
/** The mock's own EndpointId (/server/muon/identity), which learnActiveIdentity() writes onto the saved instance. */
const BOXWOOD_ID = 'mockendpointboxwood367a'
const BOXWOOD_NAME = 'Boxwood 367a'
const PRINTER_HOST = '192.168.1.50'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const KEYS = ['plate', 'material', 'clean'] as const

/** The checklist is up, empty, and the start button is off. */
async function expectEmptyChecklist (scope: ReturnType<Page['locator']>, button: ReturnType<Page['locator']>) {
  await expect(scope.getByTestId('preprint-checklist')).toBeVisible()
  await expect(scope.getByTestId('preprint-count')).toHaveText('0 of 3 checked')
  await expect(scope.getByTestId('preprint-plate')).toContainText('Plate clear')
  await expect(scope.getByTestId('preprint-material')).toContainText('Correct material loaded')
  await expect(scope.getByTestId('preprint-clean')).toContainText('Plate clean')
  await expect(button).toBeDisabled()
}

/** Two of three keeps Start off; the third turns it on. */
async function tickAll (scope: ReturnType<Page['locator']>, button: ReturnType<Page['locator']>) {
  for (const key of KEYS.slice(0, 2)) await scope.getByTestId(`preprint-${key}`).click()
  await expect(scope.getByTestId('preprint-count')).toHaveText('2 of 3 checked')
  await expect(button).toBeDisabled()
  await scope.getByTestId('preprint-clean').click()
  await expect(scope.getByTestId('preprint-count')).toHaveText('3 of 3 checked')
  await expect(button).toBeEnabled()
}

/** The printer Fluidd is on is the account's Boxwood, loaded with PLA on a 0.4 mm nozzle: Hex planter (PLA, 0.4) fits it. */
async function boxwoodOnPla (page: Page, account: any, models: any) {
  await page.addInitScript(([apiUrl, name, endpointId]) => {
    localStorage.setItem('appInstances', JSON.stringify([{ apiUrl, name, endpointId, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: false }]))
  }, [API, BOXWOOD_NAME, BOXWOOD_ID])
  await usePrinter(page, overlay(PRESETS.idleHomed(), {
    save_variables: { variables: { muon_material: '"PLA"', muon_material_colour: '' } },
    configfile: { settings: { extruder: { nozzle_diameter: 0.4 } } }
  }), { ticks: false })
  models.items.push(ownItem('a', { name: 'Hex planter', material: 'PLA' }))
  account.printers.push({ id: BOXWOOD_ID, name: BOXWOOD_NAME, model: 'M1', state: 'ready', version: '1.0.0', linked_at: 0, last_seen: 0, online: true, online_since: 0 } as never)
  await answerStartCheck(page)
  // What the page sends over HTTP: the file, then the start. Recorded, never the websocket's printer.print.start.
  const starts: unknown[] = []
  await page.route(`${API}/server/files/upload`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ headers: CORS, json: { item: { path: 'Hex planter.gcode', root: 'gcodes' }, result: 'success' } }))
  await page.route(`${API}/printer/print/start`, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    starts.push(route.request().postDataJSON())
    return route.fulfill({ headers: CORS, json: { result: 'ok' } })
  })
  return starts
}

test.describe('Library Print on…', () => {
  test.use({ signedIn: true })

  async function openPrintOn (page: Page, account: any, models: any, open: (path: string) => Promise<void>) {
    const starts = await boxwoodOnPla(page, account, models)
    await open('/library?view=mine')
    await page.getByTestId('library-shelf-sliced').getByRole('button', { name: /Print on .*: Hex planter/ }).click()
    await expect(page.getByTestId('print-on')).toBeVisible()
    return starts
  }

  test('shows the checklist instead of the plate switch; Print now turns on at three ticks and only then starts the print', async ({ page, account, models, open }) => {
    const starts = await openPrintOn(page, account, models, open)
    const dlg = page.getByTestId('print-on')
    const printNow = dlg.getByTestId('print-on-print')
    await expect(dlg.getByTestId('print-on-plate')).toHaveCount(0)
    await expect(dlg.getByTestId('print-on-check-title')).toContainText('Check Boxwood')
    await expectEmptyChecklist(dlg, printNow)
    await expect(dlg.getByTestId('print-on-hint')).toHaveText('Print now turns on when all three are ticked.')
    expect(starts).toEqual([])
    await expect(printNow).toHaveAccessibleDescription('Print now turns on when all three are ticked.')
    await tickAll(dlg, printNow)
    await expect(printNow).not.toHaveAttribute('aria-describedby')
    await expect(dlg.getByTestId('print-on-hint')).toHaveText('All three are ticked. You are good to go.')
    expect(starts).toEqual([])
    await printNow.click()
    await expect.poll(() => starts).toHaveLength(1)
    expect(starts[0]).toEqual({ filename: 'Hex planter.gcode' })
  })

  test('Cancel sends nothing', async ({ page, account, models, open }) => {
    const starts = await openPrintOn(page, account, models, open)
    const dlg = page.getByTestId('print-on')
    await dlg.getByTestId('preprint-all').click()
    await expect(dlg.getByTestId('print-on-print')).toBeEnabled()
    await dlg.getByTestId('print-on-cancel').click()
    await expect(dlg).toBeHidden()
    expect(starts).toEqual([])
  })
})

test.describe('Library print hand-off', () => {
  test.use({ signedIn: true })

  test('asks the checklist on Start print, sends /printer/print/start only after Start, and Cancel sends nothing', async ({ page, account, models, open }) => {
    const starts = await boxwoodOnPla(page, account, models)
    // Version 1 of an item lists its G-code as a-g1; the fake's download serves bytes that match that listing.
    await open('/print?library=a&version=1&file=a-g1')

    await page.getByTestId('handoff-printer').selectOption({ index: 1 })
    await page.getByRole('button', { name: 'Confirm and upload' }).click()
    const start = page.getByTestId('handoff-start')
    await expect(start).toBeEnabled()
    expect(starts).toEqual([])

    // Cancel: nothing is sent.
    await start.click()
    const dlg = page.getByTestId('confirm')
    await expectEmptyChecklist(dlg, dlg.getByTestId('confirm-ok'))
    await expect(dlg.getByTestId('preprint-hint')).toHaveText('Start print turns on when all three are ticked.')
    await dlg.getByTestId('confirm-cancel').click()
    await expect(dlg).toHaveCount(0)
    expect(starts).toEqual([])

    // Start: three ticks, then exactly one start.
    await start.click()
    await tickAll(dlg, dlg.getByTestId('confirm-ok'))
    await dlg.getByTestId('confirm-ok').click()
    await expect.poll(() => starts).toEqual([{ filename: 'Hex planter.gcode' }])
  })
})

test.describe('Foreign printer Jobs', () => {
  /** A saved OctoPrint at PRINTER_HOST, in the foreign registry's IndexedDB. */
  async function foreignPrinter (page: Page) {
    await page.addInitScript((host) => {
      const record = {
        id: 'octo-1', kind: 'octoprint', name: 'Garden Printer', host, via: 'direct', formFactor: 'bed-slinger', credentialsRef: null, addedAt: 1
      }
      const request = indexedDB.open('muon3d-foreign-printers', 1)
      request.onupgradeneeded = () => {
        const db = request.result
        db.createObjectStore('printers', { keyPath: 'id' }).put(record)
        db.createObjectStore('secrets', { keyPath: 'ref' })
        db.createObjectStore('keys', { keyPath: 'id' })
      }
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction('printers', 'readwrite')
        tx.objectStore('printers').put(record)
        tx.oncomplete = () => db.close()
      }
    }, PRINTER_HOST)
    const sent: Array<{ url: string, method: string }> = []
    // OctoPrint's live socket is refused, so the adapter falls back to polling the routes below.
    await page.routeWebSocket(/sockjs\/websocket/, ws => { ws.close() })
    await page.route(`http://${PRINTER_HOST}/**`, route => {
      const request = route.request()
      const url = new URL(request.url())
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      if (request.method() === 'POST' && url.pathname.startsWith('/api/files/local')) sent.push({ url: url.pathname, method: request.method() })
      if (url.pathname === '/api/files/local') return route.fulfill({ json: { files: [{ name: 'cube.gcode', path: 'cube.gcode', type: 'machinecode' }] }, headers: CORS })
      return route.fulfill({ json: {}, headers: CORS })
    })
    return sent
  }

  test('Print asks the checklist: Cancel sends nothing, Start sends after three ticks', async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    const sent = await foreignPrinter(page)
    // Open the foreign slug directly: fixtures' open() prepends /boxwood-367a to every non-/print path.
    await page.goto(`/${slugForAddress('Garden Printer', `http://${PRINTER_HOST}`)}/jobs`)
    await ready(page)
    const print = page.getByRole('button', { name: 'Print', exact: true }).first()
    await print.click()
    const dlg = page.getByTestId('confirm')
    await expectEmptyChecklist(dlg, dlg.getByTestId('confirm-ok'))
    await expect(dlg.getByTestId('preprint-material-match')).toContainText('Check by eye')
    await dlg.getByTestId('confirm-cancel').click()
    await expect(dlg).toHaveCount(0)
    expect(sent.filter(s => s.method === 'POST')).toEqual([])

    await print.click()
    await tickAll(dlg, dlg.getByTestId('confirm-ok'))
    await dlg.getByTestId('confirm-ok').click()
    await expect.poll(() => sent.length).toBe(1)
  })

  test('Upload and print asks the checklist before uploading anything', async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    const sent = await foreignPrinter(page)
    await page.goto(`/${slugForAddress('Garden Printer', `http://${PRINTER_HOST}`)}/jobs`)
    await ready(page)
    // Wait for ForeignPrinterJobs.created() -> connectAll() + listFiles() so the OctoPrint adapter is ready.
    await expect(page.getByRole('button', { name: 'Print', exact: true }).first()).toBeVisible()
    const file = { name: 'part.gcode', mimeType: 'text/plain', buffer: Buffer.from('G28\n') }
    // Scoped to .foreign-page because AppBar.vue also mounts a hidden input[type="file"].
    const uploadInput = page.locator('.foreign-page input[type="file"]')
    await uploadInput.setInputFiles(file)
    const dlg = page.getByTestId('confirm')
    await expectEmptyChecklist(dlg, dlg.getByTestId('confirm-ok'))
    await dlg.getByTestId('confirm-cancel').click()
    await expect(dlg).toHaveCount(0)
    expect(sent).toEqual([])

    await uploadInput.setInputFiles(file)
    await tickAll(dlg, dlg.getByTestId('confirm-ok'))
    await dlg.getByTestId('confirm-ok').click()
    await expect.poll(() => sent.length).toBe(1)
  })
})
