/**
 * KAN-9549 journey: from a model to a job on the printer, the way a person does it.
 *
 *   on Jobs, pick a model (an STL) from the computer, open it in Slice, slice it (a fake slicer that speaks
 *   printer-bridge/1, as e2e/control/open-in-slicer and print-many do), upload the result to the printer, and see
 *   the job in Jobs, ready to print.
 *
 * The printer is the shared mock (Boxwood) with its upload endpoint recorded here; the slicer is a page this test
 * serves; nothing leaves localhost and no real credentials are used.
 */
import { createHash } from 'node:crypto'
import type { Page, Route } from '@playwright/test'
import { test, expect } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from '../control/printer'

test.use({ serviceWorkers: 'block' })

const MODEL = 'solid bracket\nendsolid bracket\n'
const GCODE_TEXT = 'G28\nG1 X10 Y10 F3000\nM84\n'
const GCODE_SHA256 = createHash('sha256').update(Buffer.from(GCODE_TEXT, 'utf8')).digest('hex')
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, idempotency-key',
  'access-control-allow-methods': 'GET, POST, OPTIONS'
}

/** A slicer that takes the model it is handed (models.open) and, when "Slice" is clicked, sends the G-code back to upload. */
function slicerHtml (): string {
  const bytes = JSON.stringify([...Buffer.from(GCODE_TEXT, 'utf8')])
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="muon3d-embed-hosts" content="'self'"><title>Muon3D Slicer</title></head>
<body style="margin:0;padding:16px;background:#16191d;color:#fff;font-family:sans-serif">
<p id="state">waiting</p><p id="model"></p>
<button id="slice" type="button" disabled>Slice</button>
<pre id="result"></pre>
<script>
  const GCODE = new Uint8Array(${bytes});
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  let port = null, welcomed = false, modelName = ''
  addEventListener('message', (e) => {
    const d = e.data
    if (welcomed || e.source !== parent || !d || d.type !== 'welcome' || d.nonce !== nonce || !e.ports[0]) return
    welcomed = true
    port = e.ports[0]
    document.getElementById('state').textContent = 'welcomed'
    port.onmessage = (m) => {
      const msg = m.data
      if (!msg) return
      if (msg.event === 'models.open') {
        modelName = msg.data.files[0].name
        document.getElementById('model').textContent = modelName
        document.getElementById('slice').disabled = false
      } else if ('result' in msg) {
        document.getElementById('result').textContent = JSON.stringify({ ok: true, result: msg.result })
      } else if ('error' in msg) {
        document.getElementById('result').textContent = JSON.stringify({ ok: false, error: msg.error })
      }
    }
  })
  const hello = () => { if (!welcomed) parent.postMessage({ protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'journey-slicer', appVersion: '1', nonce, features: ['models.open', 'print.many'] }, location.origin) }
  hello()
  const timer = setInterval(() => { welcomed ? clearInterval(timer) : hello() }, 100)
  document.getElementById('slice').addEventListener('click', () => {
    const copy = GCODE.slice()
    port.postMessage({ v: 1, id: 1, op: 'print.many', params: {
      printer: null, name: modelName.replace(/\\.stl$/i, '') + '.gcode', body: copy.buffer, checksum: ${JSON.stringify(GCODE_SHA256)}, intent: 'upload',
      summary: { printerModel: 'Muon3D M1', nozzleMm: 0.4, material: 'PLA', seconds: 1800 }
    } }, [copy.buffer])
  })
</script></body></html>`
}

interface Uploads { files: string[], printed: string[] }

/** The printer's upload endpoint, recorded; and the file list Jobs reads, which gains the file once it is uploaded. */
async function recordUploads (page: Page, printer: Awaited<ReturnType<typeof usePrinter>>): Promise<Uploads> {
  const seen: Uploads = { files: [], printed: [] }
  const file = (filename: string) => ({ filename, modified: Date.now() / 1000, size: GCODE_TEXT.length, permissions: 'rw', filament_type: 'PLA', slicer: 'Muon Slicer', estimated_time: 1800, thumbnails: [] })
  const listing = () => ({
    dirs: [],
    files: seen.files.map(file),
    disk_usage: { total: 29_000_000_000, used: 6_100_000_000, free: 22_900_000_000 },
    root_info: { name: 'gcodes', permissions: 'rw' }
  })
  printer.state.answers['server.files.get_directory'] = listing()
  await page.route(new RegExp(`:${MOCK_PORT}/(?:server/files/upload|printer/print/start)`), async (route: Route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (path === '/server/files/upload') {
      const text = req.postDataBuffer()?.toString('utf8') ?? ''
      const name = /name="file";\s*filename="([^"]+)"/.exec(text)?.[1]
      if (!name) return route.continue()
      if (/name="print"/i.test(text)) seen.printed.push(name)
      seen.files.push(name)
      printer.state.answers['server.files.get_directory'] = listing()
      return route.fulfill({ status: 201, contentType: 'application/json', headers: CORS, body: JSON.stringify({ item: { path: name, root: 'gcodes', size: GCODE_TEXT.length }, print_started: false, print_queued: false }) })
    }
    if (path === '/printer/print/start') seen.printed.push('started')
    return route.continue()
  })
  return seen
}

test('a model becomes a job: pick it on Jobs, open it in Slice, slice, upload to the printer, and see it ready in Jobs', async ({ page, open, isMobile }) => {
  await page.route('**/slicer/embed.html*', route => route.fulfill({ status: 200, contentType: 'text/html', body: slicerHtml() }))
  const printer = await usePrinter(page, PRESETS.idleHomed())
  const seen = await recordUploads(page, printer)

  // 1. Pick a model from the computer.
  await open('/jobs')
  await page.getByTestId('jobs-upload-input').setInputFiles({ name: 'bracket.stl', mimeType: 'model/stl', buffer: Buffer.from(MODEL) })
  const offer = page.getByTestId('job-ready')
  await expect(offer).toContainText('bracket.stl')
  expect(seen.files).toHaveLength(0)

  // 2. Open it in Slice: the slicer has the model.
  await offer.getByTestId('job-ready-open-slice').click()
  await expect(page).toHaveURL(/\/slice$/)
  const slicer = page.frameLocator('iframe[title="Muon3D Slicer"]')
  await expect(slicer.locator('#state')).toHaveText('welcomed', { timeout: 20_000 })
  await expect(slicer.locator('#model')).toHaveText('bracket.stl')

  // 3. Slice, then upload to the printer.
  await slicer.locator('#slice').click()
  const dialog = page.getByTestId('print-many-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Upload to printers')
  await expect(dialog.getByTestId('print-many-file')).toHaveText('bracket.gcode')
  const tile = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })
  await expect(tile).toContainText('Ready', { timeout: 15_000 })
  await tile.getByTestId('tile-checkbox').click()
  const send = dialog.getByTestId('print-many-send')
  await expect(send).toHaveText('Upload to 1 printer')
  await send.click()
  const row = dialog.getByTestId('print-many-results').locator('[data-tid^="result-row-"]').filter({ hasText: 'Boxwood' })
  await expect(row.getByTestId('result-row-status')).toContainText('Uploaded', { timeout: 15_000 })
  await dialog.getByTestId('print-many-done').click()
  await expect(dialog).toBeHidden()

  // The printer got the G-code, and nothing was started.
  expect(seen.files).toEqual(['bracket.gcode'])
  expect(seen.printed).toEqual([])

  // 4. Jobs lists it, ready to print.
  await open('/jobs')
  const job = page.getByTestId('jobs-row').filter({ hasText: 'bracket' })
  await expect(job).toBeVisible({ timeout: 20_000 })
  if (!isMobile) {
    await job.click()
    await expect(page.getByTestId('jobs-warnings')).toContainText('Sliced with Muon Slicer')
  }
})
