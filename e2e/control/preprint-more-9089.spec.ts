/**
 * Pre-print checklist on the three remaining print starts (KAN-9089, R-152):
 * the Library "Print on…" dialog, the Library print hand-off page and a
 * foreign printer's Jobs page. Each shows the same three-item checklist,
 * keeps Start off until all three are ticked, sends the print only after
 * Start, and sends nothing on Cancel. Where the file's material is not known
 * the material row says "Check by eye" and never blocks.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { ownItem } from '../fakes/models'
import { ROUTE_PRINTER } from '../fakes/routes'
import { PRESETS, usePrinter } from './printer'

const API = `http://localhost:${MOCK_PORT}`
const PRINTER_HOST = '192.168.1.50'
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

test.describe('Library Print on…', () => {
  test.use({ signedIn: true })

  async function openPrintOn (page: Page, account: any, models: any, open: (path: string) => Promise<void>) {
    await page.addInitScript(([apiUrl, name, endpointId]) => {
      localStorage.setItem('appInstances', JSON.stringify([{ apiUrl, name, endpointId, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: true }]))
    }, [API, ROUTE_PRINTER.name, ROUTE_PRINTER.id])
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    printer.state.answers['printer.print.start'] = 'ok'
    models.items.push(ownItem('a', { name: 'Hex planter', material: 'PLA' }))
    account.printers.push({ id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, model: 'Muon3D M1', state: 'online', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null } as never)
    await open('/library?view=mine')
    await page.getByTestId('library-shelf-sliced').getByRole('button', { name: /Print on .*: Hex planter/ }).click()
    await expect(page.getByTestId('print-on')).toBeVisible()
    return printer
  }

  test('shows the checklist instead of the plate switch; Print now turns on at three ticks and only then sends', async ({ page, account, models, open }) => {
    const printer = await openPrintOn(page, account, models, open)
    const dlg = page.getByTestId('print-on')
    await expect(dlg.getByTestId('print-on-plate')).toHaveCount(0)
    await expectEmptyChecklist(dlg, dlg.getByTestId('print-on-print'))
    await expect(dlg.getByTestId('print-on-hint')).toHaveText('Print now turns on when all three are ticked.')
    expect(printer.called('printer.print.start')).toEqual([])
    await tickAll(dlg, dlg.getByTestId('print-on-print'))
    await expect(dlg.getByTestId('print-on-hint')).toHaveText('All three are ticked. You are good to go.')
  })

  test('Cancel sends nothing', async ({ page, account, models, open }) => {
    const printer = await openPrintOn(page, account, models, open)
    const dlg = page.getByTestId('print-on')
    await dlg.getByTestId('preprint-all').click()
    await dlg.getByTestId('print-on-cancel').click()
    await expect(dlg).toBeHidden()
    expect(printer.called('printer.print.start')).toEqual([])
  })
})

test.describe('Library print hand-off', () => {
  test.use({ signedIn: true })

  test('asks the checklist on Start print, sends /printer/print/start only after Start, and Cancel sends nothing', async ({ page, account, models, open }) => {
    await page.addInitScript(([apiUrl, name, endpointId]) => {
      localStorage.setItem('appInstances', JSON.stringify([{ apiUrl, name, endpointId, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: true }]))
    }, [API, ROUTE_PRINTER.name, ROUTE_PRINTER.id])
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    models.items.push(ownItem('a', { name: 'Hex planter', material: 'PLA' }))
    account.printers.push({ id: ROUTE_PRINTER.id, name: ROUTE_PRINTER.name, model: 'Muon3D M1', state: 'online', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null } as never)
    const starts: unknown[] = []
    await page.route(`${API}/server/files/upload`, route => route.fulfill({ json: { item: { path: 'Hex planter.gcode', root: 'gcodes' }, result: 'success' } }))
    await page.route(`${API}/printer/print/start`, route => { starts.push(route.request().postDataJSON()); return route.fulfill({ json: { result: 'ok' } }) })
    await open('/print?library=a&version=1&file=a-g')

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
    // The file's material is not known here: it shows the unknown state and never blocks.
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
      const request = indexedDB.open('muon3d-foreign-printers', 1)
      request.onupgradeneeded = () => {
        const db = request.result
        db.createObjectStore('printers', { keyPath: 'id' })
        db.createObjectStore('secrets', { keyPath: 'ref' })
        db.createObjectStore('keys', { keyPath: 'id' })
      }
      request.onsuccess = () => {
        request.result.transaction('printers', 'readwrite').objectStore('printers').put({
          id: 'octo-1', kind: 'octoprint', name: 'Garden Printer', host, via: 'direct', formFactor: 'bed-slinger', credentialsRef: null, addedAt: 1
        })
      }
    }, PRINTER_HOST)
    const sent: Array<{ url: string, method: string }> = []
    await page.route(`http://${PRINTER_HOST}/**`, route => {
      const request = route.request()
      const url = new URL(request.url())
      if (request.method() === 'POST' && url.pathname.startsWith('/api/files/local')) sent.push({ url: url.pathname, method: request.method() })
      if (url.pathname === '/api/files/local') return route.fulfill({ json: { files: [{ name: 'cube.gcode', path: 'cube.gcode', type: 'machinecode' }] }, headers: { 'access-control-allow-origin': '*' } })
      return route.fulfill({ json: {}, headers: { 'access-control-allow-origin': '*' } })
    })
    return sent
  }

  test('Print asks the checklist: Cancel sends nothing, Start sends after three ticks', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    const sent = await foreignPrinter(page)
    await open('/garden-printer/jobs')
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

  test('Upload and print asks the checklist before uploading anything', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    const sent = await foreignPrinter(page)
    await open('/garden-printer/jobs')
    const file = { name: 'part.gcode', mimeType: 'text/plain', buffer: Buffer.from('G28\n') }
    await page.locator('input[type="file"]').setInputFiles(file)
    const dlg = page.getByTestId('confirm')
    await expectEmptyChecklist(dlg, dlg.getByTestId('confirm-ok'))
    await dlg.getByTestId('confirm-cancel').click()
    await expect(dlg).toHaveCount(0)
    expect(sent).toEqual([])

    await page.locator('input[type="file"]').setInputFiles(file)
    await tickAll(dlg, dlg.getByTestId('confirm-ok'))
    await dlg.getByTestId('confirm-ok').click()
    await expect.poll(() => sent.length).toBe(1)
  })
})
