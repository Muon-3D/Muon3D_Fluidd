/**
 * KAN-9078 (P4 of KAN-9074): "Print on printers" in Fluidd's Slice page.
 *
 * A fake /slicer/embed.html speaks printer-bridge/1 for real: it posts `hello`
 * with `print.many`, receives `welcome` with the transferred MessagePort, sends
 * `print.many` with a real G-code + SHA-256 checksum, and writes progress and
 * results into the DOM (#capabilities, #progress, #result).
 *
 * Every send test exercises at least TWO real printers over HTTP: Fluidd's
 * selected mock printer (Boxwood) and a second browser-saved LAN printer
 * (Walnut, plus Oak for busy/queue scenarios) whose API routes are answered by
 * Playwright and recorded (filename, checksum, no print=true, start/queue).
 */
import { createHash } from 'node:crypto'
import type { FrameLocator, Locator, Page, Route } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'
import { pressStopOnTop, stopBox, stopOnTop } from './stop-press'

/**
 * The slicer page's result, once it has written one: the bridge writes it a moment after the dialog closes, so it is
 * waited for, for at most 10 s, and a red names the text that was there.
 */
async function sliceResult (frame: FrameLocator) {
  let text = ''
  await expect.poll(async () => {
    text = (await frame.locator('#result').textContent())?.trim() ?? ''
    return text !== ''
  }, { timeout: 10_000, message: 'the slicer page has a result' }).toBe(true)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`The slicer page's result is not JSON: ${text}`)
  }
}

test.use({ serviceWorkers: 'block' })

const MOCK = `http://localhost:${MOCK_PORT}`
const WALNUT_HOST = '192.168.77.21'
const WALNUT_URL = `http://${WALNUT_HOST}`
const OAK_HOST = '192.168.77.22'
const OAK_URL = `http://${OAK_HOST}`
const ELDER_HOST = '192.168.77.23'
const VIEWER_HOST = '192.168.77.24'

const WALNUT_ID = '1'.repeat(64)
const OAK_ID = '2'.repeat(64)
const ELDER_ID = '3'.repeat(64)
const VIEWER_ID = '4'.repeat(64)

const GCODE_TEXT = 'G28\nG1 X10 Y10 F3000\nM84\n'
const GCODE_BYTES = Buffer.from(GCODE_TEXT, 'utf8')
const GCODE_SHA256 = createHash('sha256').update(GCODE_BYTES).digest('hex')

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, idempotency-key',
  'access-control-allow-methods': 'GET, POST, OPTIONS'
}

interface RecordedUpload {
  filename: string | null;
  checksum: string | null;
  root: string | null;
  hasPrintField: boolean;
}

interface RecordedPrinter {
  uploads: RecordedUpload[];
  starts: string[];
  queues: string[][];
  state: string;
  filename: string;
  failUploadStatus: number | null;
  failUploadMessage: string;
  /** Optional promise gate that delays answering POST /server/files/upload until resolved. */
  holdUpload?: Promise<void>;
}

/** Ticks each picked printer's own plate. */
async function tickPlates (dialog: Locator) {
  for (const tick of await dialog.getByTestId('print-many-plates').locator('input').all()) await tick.check()
}

function parseMultipart (raw: Buffer | null): RecordedUpload {
  const text = raw ? raw.toString('utf8') : ''
  const filename = /name="file";\s*filename="([^"]+)"/.exec(text)?.[1] ?? null
  const checksum = /name="checksum"\r\n\r\n([0-9a-f]{64})/.exec(text)?.[1] ?? null
  const root = /name="root"\r\n\r\n([^\r\n]+)/.exec(text)?.[1] ?? null
  const hasPrintField = /name="print"/i.test(text) || /print=true/i.test(text)
  return { filename, checksum, root, hasPrintField }
}

function makeFakeSlicerHtml (): string {
  const bytesJson = JSON.stringify([...GCODE_BYTES])
  return `<!doctype html>
<html>
<head>
  <meta name="muon3d-embed-hosts" content="'self'">
  <title>Fake Muon3D Slicer</title>
</head>
<body style="margin:0;padding:16px;background:#16191d;color:#fff;font-family:sans-serif">
  <div id="status">connecting</div>
  <div id="capabilities"></div>
  <button id="send-print" type="button">Send print</button>
  <button id="send-queue" type="button">Send queue</button>
  <button id="send-upload" type="button">Send upload</button>
  <pre id="progress">[]</pre>
  <pre id="result"></pre>
  <script>
    const GCODE = new Uint8Array(${bytesJson});
    const CHECKSUM = ${JSON.stringify(GCODE_SHA256)};
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    let port = null;
    let welcomed = false;
    let nextId = 1;
    const progressLog = [];

    window.addEventListener('message', (e) => {
      if (welcomed || e.source !== parent || !e.data || e.data.type !== 'welcome' || e.data.nonce !== nonce || !e.ports[0]) return;
      welcomed = true;
      port = e.ports[0];
      document.getElementById('status').textContent = 'ready';
      document.getElementById('capabilities').textContent = JSON.stringify(e.data.capabilities || []);
      port.onmessage = (m) => {
        const msg = m.data;
        if (!msg) return;
        if ('progress' in msg) {
          progressLog.push(msg.progress);
          document.getElementById('progress').textContent = JSON.stringify(progressLog);
          return;
        }
        if ('result' in msg) {
          document.getElementById('result').textContent = JSON.stringify({ ok: true, result: msg.result });
          return;
        }
        if ('error' in msg) {
          document.getElementById('result').textContent = JSON.stringify({ ok: false, error: msg.error });
        }
      };
    });

    const helloTimer = setInterval(() => {
      if (welcomed) { clearInterval(helloTimer); return; }
      parent.postMessage({
        protocol: 'printer-bridge',
        type: 'hello',
        versions: [1],
        app: 'e2e-slicer',
        appVersion: '0.6.0',
        nonce,
        features: ['ui.look', 'print.many']
      }, location.origin);
    }, 50);

    function sendMany(intent) {
      if (!port) return;
      document.getElementById('result').textContent = '';
      const copy = GCODE.slice();
      port.postMessage({
        v: 1,
        id: nextId++,
        op: 'print.many',
        params: {
          printer: null,
          name: 'benchy.gcode',
          body: copy.buffer,
          checksum: CHECKSUM,
          intent,
          summary: {
            printerModel: 'Muon3D M1',
            nozzleMm: 0.4,
            material: 'PLA',
            seconds: 2640
          }
        }
      }, [copy.buffer]);
    }

    document.getElementById('send-print').addEventListener('click', () => sendMany('print'));
    document.getElementById('send-queue').addEventListener('click', () => sendMany('queue'));
    document.getElementById('send-upload').addEventListener('click', () => sendMany('upload'));
  </script>
</body>
</html>`
}

async function serveFakeSlicer (page: Page) {
  const html = makeFakeSlicerHtml()
  await page.route('**/slicer/embed.html*', (route: Route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: html })
  )
}

/** Intercepts HTTP send-many endpoints on the selected mock printer (Boxwood) while leaving Fluidd's own reads intact. */
async function recordSelectedPrinter (page: Page, initialState = 'standby', initialFilename = ''): Promise<RecordedPrinter> {
  const rec: RecordedPrinter = {
    uploads: [],
    starts: [],
    queues: [],
    state: initialState,
    filename: initialFilename,
    failUploadStatus: null,
    failUploadMessage: 'Disk full'
  }
  await page.route(new RegExp(`:${MOCK_PORT}/(?:printer/objects/query|server/files/upload|printer/print/start|server/job_queue/job)`), async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'GET' && url.pathname === '/printer/objects/query' && url.search.includes('print_stats=state,filename')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ result: { status: { print_stats: { state: rec.state, filename: rec.filename } } } })
      })
    }
    if (req.method() === 'POST' && url.pathname === '/server/files/upload') {
      if (rec.holdUpload) await rec.holdUpload
      const upload = parseMultipart(req.postDataBuffer())
      rec.uploads.push(upload)
      if (rec.failUploadStatus) {
        return route.fulfill({
          status: rec.failUploadStatus,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ error: { message: rec.failUploadMessage } })
        })
      }
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          item: { path: upload.filename ?? 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
          print_started: false,
          print_queued: false
        })
      })
    }
    if (req.method() === 'POST' && url.pathname === '/printer/print/start') {
      const body = req.postDataJSON() as { filename: string }
      rec.starts.push(body.filename)
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ result: 'ok' }) })
    }
    if (req.method() === 'POST' && url.pathname === '/server/job_queue/job') {
      const body = req.postDataJSON() as { filenames: string[] }
      rec.queues.push(body.filenames)
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ result: { queued_jobs: [] } }) })
    }
    return route.continue()
  })
  return rec
}

/** Serves a synthetic LAN printer at `apiUrl` answering discovery probes, status, upload, start and queue. */
async function serveLanPrinter (
  page: Page,
  opts: {
    apiUrl: string;
    name: string;
    endpointId: string;
    state?: string;
    filename?: string;
    progress?: number;
    linked?: boolean;
  }
): Promise<RecordedPrinter> {
  const rec: RecordedPrinter = {
    uploads: [],
    starts: [],
    queues: [],
    state: opts.state ?? 'standby',
    filename: opts.filename ?? '',
    failUploadStatus: null,
    failUploadMessage: 'No space left on device'
  }
  await page.route(`${opts.apiUrl}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS })
    }
    if (url.pathname === '/server/muon/identity') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          name: opts.name,
          display: opts.name,
          endpoint_id: opts.endpointId,
          entry: 'open'
        })
      })
    }
    if (url.pathname === '/server/muon/link') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ result: { phase: opts.linked ? 'linked' : 'unlinked' } })
      })
    }
    if (req.method() === 'GET' && url.pathname === '/printer/objects/query') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          result: {
            status: {
              webhooks: { state: 'ready' },
              print_stats: { state: rec.state, filename: rec.filename },
              virtual_sdcard: { progress: opts.progress ?? (rec.state === 'printing' ? 0.42 : 0) },
              display_status: { progress: opts.progress ?? (rec.state === 'printing' ? 0.42 : 0) }
            }
          }
        })
      })
    }
    if (req.method() === 'POST' && url.pathname === '/server/files/upload') {
      if (rec.holdUpload) await rec.holdUpload
      const upload = parseMultipart(req.postDataBuffer())
      rec.uploads.push(upload)
      if (rec.failUploadStatus) {
        return route.fulfill({
          status: rec.failUploadStatus,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ error: { message: rec.failUploadMessage } })
        })
      }
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          item: { path: upload.filename ?? 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
          print_started: false,
          print_queued: false
        })
      })
    }
    if (req.method() === 'POST' && url.pathname === '/printer/print/start') {
      const body = req.postDataJSON() as { filename: string }
      rec.starts.push(body.filename)
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ result: 'ok' }) })
    }
    if (req.method() === 'POST' && url.pathname === '/server/job_queue/job') {
      const body = req.postDataJSON() as { filenames: string[] }
      rec.queues.push(body.filenames)
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ result: { queued_jobs: [] } }) })
    }
    return route.fulfill({ status: 404, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ error: { message: 'Not found' } }) })
  })
  return rec
}

async function seedSavedPrinters (page: Page, extras: Array<{ name: string, apiUrl: string, endpointId?: string }>) {
  await page.addInitScript(({ mockUrl, extras }) => {
    localStorage.setItem('appInstances', JSON.stringify([
      { name: 'Boxwood', apiUrl: mockUrl, socketUrl: `${mockUrl.replace(/^http/, 'ws')}/websocket`, active: true },
      ...extras.map(p => ({
        name: p.name,
        apiUrl: p.apiUrl,
        socketUrl: `${p.apiUrl.replace(/^http/, 'ws')}/websocket`,
        active: false,
        ...(p.endpointId ? { endpointId: p.endpointId } : {})
      }))
    ]))
  }, { mockUrl: MOCK, extras })
}

function cloudPrinter (id: string, name: string, extra: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000)
  return {
    id,
    name,
    model: 'M1',
    version: '1.0.0',
    linked_at: 1_700_000_000,
    last_seen: now,
    online: true,
    online_since: 1_700_000_000,
    role: 'operator',
    ...extra
  }
}

async function openFakeSlicer (page: Page, open: (path: string) => Promise<void>) {
  await open('/slice')
  const frame = page.frameLocator('iframe[title="Muon3D Slicer"]')
  await expect(frame.locator('#status')).toHaveText('ready', { timeout: 20_000 })
  await expect(frame.locator('#capabilities')).toContainText('print.many')
  return frame
}

test('b. pick two ready printers, tick plate clear, Print on 2 printers -> both upload (checksum, no print=true) and start', async ({ page, open }, testInfo) => {
  await serveFakeSlicer(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  const boxwood = await recordSelectedPrinter(page)
  const walnut = await serveLanPrinter(page, { apiUrl: WALNUT_URL, name: 'Walnut', endpointId: WALNUT_ID })
  await seedSavedPrinters(page, [{ name: 'Walnut', apiUrl: WALNUT_URL, endpointId: WALNUT_ID }])

  const frame = await openFakeSlicer(page, open)
  await frame.locator('#send-print').click()

  const dialog = page.getByTestId('print-many-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Print on printers')
  await expect(dialog.getByTestId('print-many-file')).toHaveText('benchy.gcode')

  const boxwoodTile = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })
  const walnutTile = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Walnut' })
  await expect(boxwoodTile).toContainText('Ready')
  await expect(walnutTile).toContainText('Ready', { timeout: 15_000 })

  const sendBtn = dialog.getByTestId('print-many-send')
  await expect(sendBtn).toBeDisabled()

  await boxwoodTile.getByTestId('tile-checkbox').click()
  await walnutTile.getByTestId('tile-checkbox').click()
  await expect(sendBtn).toHaveText('Print on 2 printers')
  await expect(sendBtn).toBeEnabled()

  await tickPlates(dialog)
  await expect(sendBtn).toBeEnabled()

  await testInfo.attach(`print-many-picked-${testInfo.project.name}`, {
    body: await dialog.screenshot(),
    contentType: 'image/png'
  })

  await sendBtn.click()

  const results = dialog.getByTestId('print-many-results')
  await expect(results).toBeVisible()
  const boxwoodRow = results.locator('[data-tid^="result-row-"]').filter({ hasText: 'Boxwood' })
  const walnutRow = results.locator('[data-tid^="result-row-"]').filter({ hasText: 'Walnut' })
  await expect(boxwoodRow.getByTestId('result-row-status')).toHaveText('Printing ✓', { timeout: 15_000 })
  await expect(walnutRow.getByTestId('result-row-status')).toHaveText('Printing ✓', { timeout: 15_000 })

  await testInfo.attach(`print-many-results-${testInfo.project.name}`, {
    body: await dialog.screenshot(),
    contentType: 'image/png'
  })

  expect(boxwood.uploads).toHaveLength(1)
  expect(boxwood.uploads[0]).toEqual({ filename: 'benchy.gcode', checksum: GCODE_SHA256, root: 'gcodes', hasPrintField: false })
  expect(boxwood.starts).toEqual(['benchy.gcode'])

  expect(walnut.uploads).toHaveLength(1)
  expect(walnut.uploads[0]).toEqual({ filename: 'benchy.gcode', checksum: GCODE_SHA256, root: 'gcodes', hasPrintField: false })
  expect(walnut.starts).toEqual(['benchy.gcode'])

  await dialog.getByTestId('print-many-done').click()
  await expect(dialog).toBeHidden()

  const parsed = await sliceResult(frame)
  expect(parsed.ok, JSON.stringify(parsed)).toBe(true)
  expect(parsed.result.results).toEqual([
    expect.objectContaining({ name: 'Boxwood', outcome: 'started' }),
    expect.objectContaining({ name: 'Walnut', outcome: 'started' })
  ])
})

test('a printer without a tick only gets the file, is told so before Send, and can be tried again (KAN-13897)', async ({ page, open }, testInfo) => {
  await serveFakeSlicer(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await recordSelectedPrinter(page)
  const walnut = await serveLanPrinter(page, { apiUrl: WALNUT_URL, name: 'Walnut', endpointId: WALNUT_ID })
  await seedSavedPrinters(page, [{ name: 'Walnut', apiUrl: WALNUT_URL, endpointId: WALNUT_ID }])
  const frame = await openFakeSlicer(page, open)
  await frame.locator('#send-print').click()

  const dialog = page.getByTestId('print-many-dialog')
  const walnutTile = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Walnut' })
  await expect(walnutTile).toContainText('Ready', { timeout: 15_000 })
  await dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' }).getByTestId('tile-checkbox').click()
  await walnutTile.getByTestId('tile-checkbox').click()
  await dialog.getByTestId('print-many-plates').locator('label').filter({ hasText: 'Boxwood' }).locator('input').check()
  const note = dialog.getByTestId('print-many-untick')
  await expect(note).toHaveText('A printer without a tick only gets the file: nothing starts on it.')
  const shot = async (name: string) => {
    const size = page.viewportSize()!
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${size.width}x${size.height}.png` })
  }
  await note.scrollIntoViewIfNeeded()
  await shot('print-many-pick')
  await dialog.getByTestId('print-many-send').click()

  const row = dialog.getByTestId('print-many-results').locator('[data-tid^="result-row-"]').filter({ hasText: 'Walnut' })
  await expect(row.getByTestId('result-row-status')).toContainText('Uploaded, not started', { timeout: 15_000 })
  await expect(row.getByTestId('result-retry')).toBeEnabled()
  await shot('print-many-results')
  expect(walnut.starts).toEqual([])
  await row.getByTestId('result-retry').click()
  await expect(page.getByTestId('confirm-message')).toContainText('Walnut')
  await page.getByTestId('confirm-ok').click()
  await expect(row.getByTestId('result-row-status')).toHaveText('Printing ✓', { timeout: 15_000 })
  expect(walnut.starts).toEqual(['benchy.gcode'])
  testInfo.annotations.push({ type: 'walnut', description: `${walnut.uploads.length} uploads` })
})

test('c. Queue intent: printing printer becomes pickable, no plate tick asked, queue request sent', async ({ page, open }) => {
  await serveFakeSlicer(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await recordSelectedPrinter(page)
  const oak = await serveLanPrinter(page, {
    apiUrl: OAK_URL,
    name: 'Oak',
    endpointId: OAK_ID,
    state: 'printing',
    filename: 'bracket.gcode',
    progress: 0.42
  })
  await seedSavedPrinters(page, [{ name: 'Oak', apiUrl: OAK_URL, endpointId: OAK_ID }])

  const frame = await openFakeSlicer(page, open)
  await frame.locator('#send-print').click()

  const dialog = page.getByTestId('print-many-dialog')
  const oakTile = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Oak' })
  await expect(oakTile.getByTestId('tile-disabled-reason')).toHaveText('Printing: choose Queue', { timeout: 15_000 })
  await expect(oakTile.getByTestId('tile-checkbox')).toHaveAttribute('aria-disabled', 'true')
  await expect(dialog.getByTestId('print-many-plates')).toHaveCount(0)

  await dialog.getByTestId('intent-queue').click()
  await expect(dialog).toContainText('Queue on printers')
  await expect(dialog.getByTestId('print-many-plates')).toHaveCount(0)
  await expect(oakTile.getByTestId('tile-checkbox')).not.toHaveAttribute('aria-disabled', 'true')

  await oakTile.getByTestId('tile-checkbox').click()
  const sendBtn = dialog.getByTestId('print-many-send')
  await expect(sendBtn).toHaveText('Queue on 1 printer')
  await expect(sendBtn).toBeEnabled()
  await sendBtn.click()

  const oakRow = dialog.getByTestId('print-many-results').locator('[data-tid^="result-row-"]').filter({ hasText: 'Oak' })
  await expect(oakRow.getByTestId('result-row-status')).toHaveText('Queued ✓', { timeout: 15_000 })
  expect(oak.uploads).toHaveLength(1)
  expect(oak.uploads[0].checksum).toBe(GCODE_SHA256)
  expect(oak.uploads[0].hasPrintField).toBe(false)
  expect(oak.queues).toEqual([['benchy.gcode']])
  expect(oak.starts).toEqual([])

  await dialog.getByTestId('print-many-done').click()
  const parsed = await sliceResult(frame)
  expect(parsed.ok, JSON.stringify(parsed)).toBe(true)
  expect(parsed.result.results).toEqual([expect.objectContaining({ name: 'Oak', outcome: 'queued' })])
})

test('d. upload refusal (HTTP 507) shows Retry disabled while sending, enabled when done, and Retry succeeds', async ({ page, open }) => {
  await serveFakeSlicer(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  const boxwood = await recordSelectedPrinter(page)
  let releaseBoxwoodUpload: (() => void) | null = null
  boxwood.holdUpload = new Promise<void>((resolve) => { releaseBoxwoodUpload = resolve })
  const walnut = await serveLanPrinter(page, { apiUrl: WALNUT_URL, name: 'Walnut', endpointId: WALNUT_ID })
  walnut.failUploadStatus = 507
  walnut.failUploadMessage = 'No space left on device'
  await seedSavedPrinters(page, [{ name: 'Walnut', apiUrl: WALNUT_URL, endpointId: WALNUT_ID }])

  const frame = await openFakeSlicer(page, open)
  await frame.locator('#send-print').click()

  const dialog = page.getByTestId('print-many-dialog')
  const boxwoodTile = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })
  const walnutTile = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Walnut' })
  await expect(walnutTile).toContainText('Ready', { timeout: 15_000 })

  await boxwoodTile.getByTestId('tile-checkbox').click()
  await walnutTile.getByTestId('tile-checkbox').click()
  await tickPlates(dialog)
  await dialog.getByTestId('print-many-send').click()

  const results = dialog.getByTestId('print-many-results')
  const boxwoodRow = results.locator('[data-tid^="result-row-"]').filter({ hasText: 'Boxwood' })
  const walnutRow = results.locator('[data-tid^="result-row-"]').filter({ hasText: 'Walnut' })

  // While Boxwood is still sending, Walnut's Retry button is shown but disabled.
  await expect(walnutRow.getByTestId('result-row-status')).toContainText('Failed: No space left on device', { timeout: 15_000 })
  await expect(walnutRow.getByTestId('result-retry')).toBeVisible()
  await expect(walnutRow.getByTestId('result-retry')).toBeDisabled()
  await expect(dialog.getByTestId('print-many-done')).toBeDisabled()

  // Let Boxwood finish; Retry becomes enabled once sending settles.
  releaseBoxwoodUpload?.()
  await expect(boxwoodRow.getByTestId('result-row-status')).toHaveText('Printing ✓', { timeout: 15_000 })
  await expect(walnutRow.getByTestId('result-retry')).toBeEnabled()
  expect(boxwood.starts).toEqual(['benchy.gcode'])
  expect(walnut.starts).toEqual([])

  // Fix the route and click Retry on the failed row.
  walnut.failUploadStatus = null
  await walnutRow.getByTestId('result-retry').click()
  // The tick of the first try does not count again (KAN-13309): asked afresh, over the send dialog, the stop in reach.
  await expect(page.getByTestId('confirm-message')).toHaveText('Walnut starts printing. Is its plate empty?')
  await expect(page.getByTestId('confirm-cancel')).toHaveText('Not now')
  await expect.poll(() => stopOnTop(page)).toBe(true)
  await page.getByTestId('confirm-cancel').click()
  await expect(page.getByTestId('confirm')).toHaveCount(0)
  expect(walnut.uploads).toHaveLength(1)
  expect(walnut.starts).toEqual([])
  await walnutRow.getByTestId('result-retry').click()
  await expect(page.getByTestId('confirm-ok')).toHaveText('It\'s empty, print')
  await page.getByTestId('confirm-ok').click()
  await expect(walnutRow.getByTestId('result-row-status')).toHaveText('Printing ✓', { timeout: 15_000 })
  expect(walnut.starts).toEqual(['benchy.gcode'])

  await dialog.getByTestId('print-many-done').click()
  const parsed = await sliceResult(frame)
  expect(parsed.ok, JSON.stringify(parsed)).toBe(true)
  expect(parsed.result.results).toEqual([
    expect.objectContaining({ name: 'Boxwood', outcome: 'started' }),
    expect.objectContaining({ name: 'Walnut', outcome: 'started' })
  ])
})

test('e. close before sending -> fake slicer receives cancelled and no printer receives a request', async ({ page, open }) => {
  await serveFakeSlicer(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  const boxwood = await recordSelectedPrinter(page)
  const walnut = await serveLanPrinter(page, { apiUrl: WALNUT_URL, name: 'Walnut', endpointId: WALNUT_ID })
  await seedSavedPrinters(page, [{ name: 'Walnut', apiUrl: WALNUT_URL, endpointId: WALNUT_ID }])

  const frame = await openFakeSlicer(page, open)
  await frame.locator('#send-print').click()

  const dialog = page.getByTestId('print-many-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('print-many-cancel').click()
  await expect(dialog).toBeHidden()

  await expect.poll(async () => {
    const text = await frame.locator('#result').textContent()
    return text ? JSON.parse(text) : null
  }).toMatchObject({ ok: false, error: { kind: 'cancelled' } })

  expect(boxwood.uploads).toEqual([])
  expect(boxwood.starts).toEqual([])
  expect(walnut.uploads).toEqual([])
  expect(walnut.starts).toEqual([])
})

test('f. empty state when no printers are configured, and signed-out banner when signed out', async ({ page }) => {
  await serveFakeSlicer(page)
  // Override config.json so no default printer is added on startup.
  await page.route('**/config.json', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ defaultLocale: 'en', hosted: false, blacklist: ['localhost', '127.0.0.1'], endpoints: [] })
    })
  })
  await page.addInitScript(() => {
    localStorage.setItem('appInstances', JSON.stringify([]))
  })

  await page.goto('/slice')
  await ready(page)
  const frame = page.frameLocator('iframe[title="Muon3D Slicer"]')
  await expect(frame.locator('#status')).toHaveText('ready', { timeout: 20_000 })
  await frame.locator('#send-print').click()

  const dialog = page.getByTestId('print-many-dialog')
  await expect(dialog.getByTestId('print-many-empty')).toBeVisible()
  await expect(dialog.getByTestId('print-many-empty')).toContainText('No printers yet')
  await expect(dialog.getByTestId('print-many-add-printer')).toBeVisible()
  await expect(dialog.getByTestId('print-many-sign-in')).toContainText("Sign in to see your account's printers")
  await expect(dialog.getByTestId('print-many-send')).toBeDisabled()

  await dialog.getByTestId('print-many-add-printer').click()
  await expect(page).toHaveURL(/\/$/)
})

test('f2. signed out with saved printers shows local printers plus sign-in banner', async ({ page, open }) => {
  await serveFakeSlicer(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await recordSelectedPrinter(page)

  const frame = await openFakeSlicer(page, open)
  await frame.locator('#send-print').click()

  const dialog = page.getByTestId('print-many-dialog')
  await expect(dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })).toBeVisible()
  await expect(dialog.getByTestId('print-many-sign-in-banner')).toContainText("Sign in to see your account's printers")
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test('a. dialog shows the same printers, state labels and shared-by line as the printers page; printing one disabled', async ({ page, open }) => {
    await serveFakeSlicer(page)
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await recordSelectedPrinter(page)
    await serveLanPrinter(page, { apiUrl: WALNUT_URL, name: 'Walnut', endpointId: WALNUT_ID })
    await serveLanPrinter(page, { apiUrl: OAK_URL, name: 'Oak', endpointId: OAK_ID, state: 'printing', filename: 'bracket.gcode', progress: 0.42 })
    await serveLanPrinter(page, { apiUrl: `http://${ELDER_HOST}`, name: 'Elder', endpointId: ELDER_ID, linked: true })
    await seedSavedPrinters(page, [
      { name: 'Walnut', apiUrl: WALNUT_URL, endpointId: WALNUT_ID },
      { name: 'Oak', apiUrl: OAK_URL, endpointId: OAK_ID }
    ])

    await page.route(`${CONSOLE}/v1/printers`, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS })
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          printers: [
            cloudPrinter(ELDER_ID, 'Elder', { shared: true, sharer: { account_id: 'a-mara', display_name: 'Mara' }, role: 'operator' })
          ]
        })
      })
    })
    await page.route(`${CONSOLE}/v1/links/nearby`, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS })
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          printers: [
            { printer_id: ELDER_ID, name: 'Elder', model: 'M1', linked: true, local_addrs: [ELDER_HOST] }
          ]
        })
      })
    })

    // Check the Printers page first.
    await page.goto('/')
    await ready(page)
    const pageElder = page.getByTestId(`printer-tile-cloud:${ELDER_ID}`)
    await expect(pageElder).toBeVisible({ timeout: 15_000 })
    await expect(pageElder.getByTestId('shared-by')).toHaveText('from Mara')
    await expect(pageElder).toContainText('Ready', { timeout: 15_000 })
    const pageOak = page.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Oak' }).first()
    await expect(pageOak).toContainText('42%', { timeout: 15_000 })

    // Open Slice and verify the dialog matches the Printers page.
    const frame = await openFakeSlicer(page, open)
    await frame.locator('#send-print').click()

    const dialog = page.getByTestId('print-many-dialog')
    await expect(dialog).toBeVisible()
    const dlgBoxwood = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })
    const dlgWalnut = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Walnut' })
    const dlgOak = dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Oak' })
    const dlgElder = dialog.getByTestId(`printer-tile-cloud:${ELDER_ID}`)

    await expect(dlgBoxwood).toContainText('Ready')
    await expect(dlgWalnut).toContainText('Ready', { timeout: 15_000 })
    await expect(dlgElder).toContainText('Ready', { timeout: 15_000 })
    await expect(dlgElder.getByTestId('shared-by')).toHaveText('from Mara')
    await expect(dlgElder.getByTestId('tile-checkbox')).not.toHaveAttribute('aria-disabled', 'true')

    await expect(dlgOak).toContainText('42%', { timeout: 15_000 })
    await expect(dlgOak.getByTestId('tile-disabled-reason')).toHaveText('Printing: choose Queue')
    await expect(dlgOak.getByTestId('tile-checkbox')).toHaveAttribute('aria-disabled', 'true')
  })

  test('g. a viewer-role shared printer is disabled with "View only: ask the owner for print access"', async ({ page, open }) => {
    await serveFakeSlicer(page)
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await recordSelectedPrinter(page)
    await serveLanPrinter(page, { apiUrl: `http://${VIEWER_HOST}`, name: 'WatchOnly', endpointId: VIEWER_ID, linked: true })

    await page.route(`${CONSOLE}/v1/printers`, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS })
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          printers: [
            cloudPrinter(VIEWER_ID, 'WatchOnly', {
              shared: true,
              sharer: { account_id: 'a-sam', display_name: 'Sam' },
              role: 'viewer'
            })
          ]
        })
      })
    })
    await page.route(`${CONSOLE}/v1/links/nearby`, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS })
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          printers: [
            { printer_id: VIEWER_ID, name: 'WatchOnly', model: 'M1', linked: true, local_addrs: [VIEWER_HOST] }
          ]
        })
      })
    })

    const frame = await openFakeSlicer(page, open)
    await frame.locator('#send-print').click()

    const dialog = page.getByTestId('print-many-dialog')
    const viewerTile = dialog.getByTestId(`printer-tile-cloud:${VIEWER_ID}`)
    await expect(viewerTile).toBeVisible({ timeout: 15_000 })
    await expect(viewerTile).toContainText('Ready', { timeout: 15_000 })
    await expect(viewerTile.getByTestId('shared-by')).toHaveText('from Sam')
    await expect(viewerTile.getByTestId('tile-disabled-reason')).toHaveText('View only: ask the owner for print access')
    await expect(viewerTile.getByTestId('tile-checkbox')).toHaveAttribute('aria-disabled', 'true')
    await viewerTile.getByTestId('tile-checkbox').click({ force: true })
    await expect(viewerTile.getByTestId('tile-checkbox')).toHaveAttribute('aria-checked', 'false')
    await expect(dialog.getByTestId('print-many-send')).toBeDisabled()
  })
})

test('h. printers page itself still works (smoke for shared printers-page mixin)', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/')
  await ready(page)
  const saved = page.getByTestId('group-saved')
  await expect(saved).toBeVisible()
  const boxwood = saved.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' }).first()
  await expect(boxwood).toContainText('Ready')
  await boxwood.click()
  await expect(page).toHaveURL(/\/boxwood-367a/)
})

test('KAN-13311: STOP is in reach over the send dialog, takes one press, and the open printer is not started', async ({ page, open, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 })
  await serveFakeSlicer(page)
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await page.route('**/printer/emergency_stop', route => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: '{"result":"ok"}' }))
  const boxwood = await recordSelectedPrinter(page)
  let release: () => void = () => {}
  boxwood.holdUpload = new Promise<void>(resolve => { release = resolve })
  const walnut = await serveLanPrinter(page, { apiUrl: WALNUT_URL, name: 'Walnut', endpointId: WALNUT_ID })
  await seedSavedPrinters(page, [{ name: 'Walnut', apiUrl: WALNUT_URL, endpointId: WALNUT_ID }])

  const frame = await openFakeSlicer(page, open)
  await frame.locator('#send-print').click()
  const dialog = page.getByTestId('print-many-dialog')
  const tile = (name: string) => dialog.locator('[data-tid^="printer-tile-"]').filter({ hasText: name })
  await expect(tile('Walnut')).toContainText('Ready', { timeout: 15_000 })
  // Open and choosing: nothing is over STOP.
  await expect.poll(() => stopOnTop(page)).toBe(true)
  await tile('Boxwood').getByTestId('tile-checkbox').click()
  await tile('Walnut').getByTestId('tile-checkbox').click()
  await tickPlates(dialog)
  await dialog.getByTestId('print-many-send').click()

  const row = (name: string) => dialog.getByTestId('print-many-results').locator('[data-tid^="result-row-"]').filter({ hasText: name })
  await expect(row('Walnut').getByTestId('result-row-status')).toHaveText('Printing ✓', { timeout: 15_000 })
  // The dialog starts below the header.
  const stop = await stopBox(page)
  const shown = (await page.locator('.v-dialog.print-many-dialog').boundingBox())!
  expect(shown.y).toBeGreaterThanOrEqual(stop.y + stop.height)

  await pressStopOnTop(page)
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await expect(dialog).toBeVisible()
  release()
  await expect(row('Boxwood')).toContainText('Uploaded, not started', { timeout: 15_000 })
  expect(boxwood.starts).toEqual([])
  expect(walnut.starts).toEqual(['benchy.gcode'])
  expect(printer.called('printer.emergency_stop')).toHaveLength(1)
})

test.describe('with the 3D printer drawn', () => {
  test.use({ webgl: true })

  test('KAN-13311: STOP is in reach over the printer screen opened on the 3D printer', async ({ page, open, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 375, height: 812 })
    const printer = await usePrinter(page, PRESETS.idleHomed())
    printer.state.answers['printer.emergency_stop'] = 'ok'
    await page.route('**/printer/emergency_stop', route => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: '{"result":"ok"}' }))
    await page.route('**/panel/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body style="background:#111">screen</body>' }))
    await open('/')
    const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
    test.skip(!webgl, 'no WebGL/GPU')
    await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
    if (isMobile) await page.getByTestId('m1-part-screen').tap()
    else {
      await page.getByTestId('m1-part-screen').focus()
      await page.getByTestId('m1-part-screen').press('Enter')
    }
    await expect(page.getByTestId('m1-screen')).toHaveAttribute('data-phase', 'open')
    // KAN-13515: this screen's page says nothing about presses, so it is view only, and STOP stays on top.
    await expect(page.getByTestId('m1-screen')).toHaveAttribute('data-view-only', 'on')
    await expect(page.getByTestId('m1-screen-view-only')).toHaveText('View only until this printer is updated.', { timeout: 15_000 })
    const shield = page.getByTestId('m1-screen-shield')
    if (isMobile) await shield.tap()
    else await shield.click()
    await expect(page.getByTestId('m1-screen-view-said')).toHaveText('This screen is view only. To stop the printer, press the red stop at the top.')
    await expect(page.getByTestId('estop')).toHaveClass(/app-header__estop--point/)
    expect(await stopOnTop(page)).toBe(true)
    // Without `inert` too (a browser that has none): Tab never rests in the frame, and a forced focus is taken back.
    const frame = page.getByTestId('m1-screen-frame')
    await frame.evaluate(el => el.removeAttribute('inert'))
    const inFrame = () => frame.evaluate(el => document.activeElement === el)
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      await expect.poll(inFrame).toBe(false)
    }
    await frame.evaluate(el => (el as HTMLIFrameElement).focus())
    await expect.poll(inFrame).toBe(false)
    await pressStopOnTop(page)
    await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  })
})
