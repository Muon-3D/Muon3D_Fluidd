/**
 * Uploading over "Through Muon3D" (the relay), KAN-2124: Harry's upload failed
 * with "sending stopped by peer: error 0" and the page said nothing useful.
 *
 * The page reaches the mock printer only through the relay fake
 * (e2e/fakes/cloud.ts: the console's grant, the managed transport and axios
 * bound to it are all Control's own). Each case is run for the Upload button
 * and for a file dropped on the page, at desktop and phone size:
 *
 * - an 8 MB file shows its progress, then says it uploaded, and the printer
 *   received every byte;
 * - what the printer's gateway refuses (403, 411, 413, 429) is shown in its
 *   own words, and the connection is kept: the next upload goes over the same
 *   route with no new grant, so no new dial;
 * - a stream the printer stopped (the old "sending stopped by peer") is also
 *   reported, and also keeps the connection.
 */
import type { Page, Route, TestInfo } from '@playwright/test'
import { test, expect } from '../fixtures'
import { useCloudRoute, type CloudRoute } from '../fakes/cloud'
import { usePrinter, PRESETS } from './printer'
import { MOCK_PORT } from '../ports'

// A service worker that takes over mid-load fetches muon_link_web.js itself,
// past page.route, and the page gets the real client instead of the relay fake.
test.use({ signedIn: true, serviceWorkers: 'block' })

const SIZE = 8 * 1024 * 1024
const NAME = 'big.gcode'

/** Every byte the file holds: a repeating run, so a short or shifted body does not compare equal. */
const content = () => Buffer.from(Array.from({ length: 251 }, (_, i) => i))
function bigFile () {
  const unit = content()
  const bytes = Buffer.alloc(SIZE)
  for (let at = 0; at < SIZE; at += unit.length) unit.copy(bytes, at, 0, Math.min(unit.length, SIZE - at))
  return bytes
}

/** The printer's side of an upload: held until released, then answered. */
interface Printer {
  /** The files (and their byte counts) the mock printer received, in order. */
  received: Array<{ name: string, bytes: number, same: boolean }>;
  /** What the next upload is answered with (a refusal's status and words), once. */
  refuse: (status: number, reason: string, type?: string) => void;
  /** Holds each upload's answer until `release()`. */
  hold: () => void;
  release: () => void;
  /** Makes the next upload fail the way a stopped stream does: the request never gets an answer. */
  stopStream: () => Promise<void>;
}

async function usePrinterUploads (page: Page): Promise<Printer> {
  const received: Printer['received'] = []
  let refusal: { status: number, reason: string, type: string } | null = null
  let gate: Promise<void> | null = null
  let open = () => {}
  const expected = bigFile()

  await page.route(new RegExp(`:${MOCK_PORT}/server/files/upload`), async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    const body = request.postDataBuffer() ?? Buffer.alloc(0)
    const head = body.indexOf('filename="')
    const name = head < 0 ? '' : /filename="([^"]+)"/.exec(body.subarray(head, head + 300).toString('latin1'))?.[1] ?? ''
    const start = head < 0 ? -1 : body.indexOf('\r\n\r\n', head) + 4
    const file = start > 3 ? body.subarray(start, start + SIZE) : Buffer.alloc(0)
    received.push({ name, bytes: file.length, same: file.equals(expected) })
    if (gate) await gate
    const cors = { 'access-control-allow-origin': '*' }
    if (refusal) {
      const { status, reason, type } = refusal
      refusal = null
      return route.fulfill({ status, contentType: type, headers: cors, body: reason })
    }
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      headers: cors,
      body: JSON.stringify({ result: { item: { path: name, root: 'gcodes', size: file.length }, print_started: false, action: 'create_file' } })
    })
  })

  return {
    received,
    refuse: (status, reason, type = 'text/plain') => { refusal = { status, reason, type } },
    hold: () => { gate = new Promise(resolve => { open = resolve }) },
    release: () => { open(); gate = null },
    // The fake client forwards with window.fetch; a stopped stream is that call failing as quinn words it.
    stopStream: () => page.evaluate(() => {
      const real = window.fetch
      window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input instanceof Request ? input.url : input).includes('/server/files/upload')) {
          window.fetch = real
          return Promise.reject(new Error('sending stopped by peer: error 0'))
        }
        return real(input, init)
      }
    })
  }
}

/**
 * How many times the page dialled the printer through the relay. The relay
 * fake (cloud.ts) is left as it is; this wraps the module it serves, counting
 * each `connect`, which is a dial: a request that drops the connection makes
 * the next one dial again.
 */
async function countDials (page: Page) {
  await page.route(/muon_link_web\.js(\?.*)?$/, route => {
    const url = route.request().url()
    if (url.includes('e2e-fake')) return route.fallback()
    const fake = JSON.stringify(`${url}${url.includes('?') ? '&' : '?'}e2e-fake`)
    return route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      body: `
import init, { MuonEndpoint as Fake } from ${fake}
export default init
export const MuonEndpoint = {
  async create () {
    const endpoint = await Fake.create()
    const connect = endpoint.connect.bind(endpoint)
    endpoint.connect = async id => { window.__e2eDials = (window.__e2eDials || 0) + 1; return connect(id) }
    return endpoint
  }
}
`
    })
  })
  return () => page.evaluate(() => (window as { __e2eDials?: number }).__e2eDials ?? 0)
}

/** Every toast's text, in order: the page has one slot, and a later toast takes it. */
async function toasts (page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window as any).__toasts = seen
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-tid="flash-message"]')) {
        const text = (el.textContent ?? '').trim()
        if (text && seen[seen.length - 1] !== text) seen.push(text)
      }
    }).observe(document, { subtree: true, childList: true, characterData: true })
  })
  return () => page.evaluate(() => ((window as any).__toasts as string[]).join(' | '))
}

async function pick (page: Page) {
  await page.getByTestId('jobs-upload-input').setInputFiles({ name: NAME, mimeType: 'text/x-gcode', buffer: bigFile() })
}

async function drop (page: Page) {
  await page.evaluate(({ size, name }) => {
    // Same bytes as bigFile() above; the drop carries them in `files`, the path
    // a browser takes when there are no file-system entries.
    const bytes = new Uint8Array(size)
    for (let i = 0; i < size; i++) bytes[i] = i % 251
    const file = new File([bytes], name, { type: 'text/x-gcode' })
    const data = { items: [], files: [file], types: ['Files'], dropEffect: 'none' }
    for (const type of ['dragenter', 'drop']) {
      const event = new DragEvent(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: data })
      window.dispatchEvent(event)
    }
  }, { size: SIZE, name: NAME })
}

/** The page on the relay route, past its first dial, with the printer taking uploads. */
async function onTheRelay (page: Page, open: (path: string) => Promise<void>, account: Parameters<typeof useCloudRoute>[1]) {
  const cloud: CloudRoute = await useCloudRoute(page, account)
  const dialled = await countDials(page)
  await usePrinter(page, PRESETS.idleHomed({ position: [150, 100, 10] }))
  const printer = await usePrinterUploads(page)
  const said = await toasts(page)
  await open('/jobs')
  await expect.poll(() => cloud.requests).toContain('GET /websocket')
  // The relay is the only way to the printer here, and it was dialled once.
  expect(await page.evaluate(() => typeof (window as { __e2eCloud?: unknown }).__e2eCloud === 'function')).toBe(true)
  expect(await dialled()).toBe(1)
  // A file picked or dropped before the printer is ready is ignored, as it is on the page.
  await expect(page.getByTestId('jobs-upload')).toBeEnabled()
  return { cloud, dialled, printer, said }
}

async function shot (page: Page, info: TestInfo, id: string) {
  const dir = process.env.DONE_DIR
  if (dir) await page.screenshot({ path: `${dir}/${id}-${info.project.name}.png` })
}

for (const [how, act] of [['the Upload button', pick], ['drag and drop', drop]] as const) {
  test.describe(how, () => {
    test('an 8 MB file over the relay shows progress, says it uploaded, and the printer got every byte', async ({ page, open, account }, info) => {
      const { cloud, printer, said, dialled } = await onTheRelay(page, open, account)
      printer.hold()
      await act(page)

      // On its way: the strip names the file and its size, whatever page this is.
      const strip = page.getByTestId('upload-progress')
      await expect(strip).toBeVisible()
      await expect(strip).toContainText(NAME)
      await expect(page.getByTestId('upload-progress-state')).toHaveText('Sending 8.0 MB')
      await expect(page.getByTestId('upload-progress-bar')).toHaveAttribute('aria-valuenow', '0')
      await expect.poll(() => printer.received.length).toBe(1)
      await shot(page, info, 'CN-06')

      printer.release()
      await expect.poll(said).toContain(`Uploaded ${NAME}`)
      await expect(strip).toHaveCount(0)

      expect(printer.received).toEqual([{ name: NAME, bytes: SIZE, same: true }])
      expect(cloud.requests).toContain('POST /server/files/upload')
      expect(await dialled()).toBe(1)
    })

    for (const [status, reason, type] of [
      [403, 'muon-link refused this upload: a remote session uploads to the gcodes root only', 'text/plain'],
      [411, 'the upload has no Content-Length', 'text/plain'],
      [413, 'the file is larger than this printer takes over Muon3D', 'text/plain'],
      [429, JSON.stringify({ error: { code: 429, message: 'too many uploads at once, wait a moment' } }), 'application/json']
    ] as const) {
      test(`a ${status} from the printer says why, and the relay is kept`, async ({ page, open, account }) => {
        const { cloud, printer, said, dialled } = await onTheRelay(page, open, account)
        const words = type === 'application/json' ? JSON.parse(reason).error.message : reason

        printer.refuse(status, reason, type)
        await act(page)
        await expect.poll(said).toContain(`Upload of ${NAME} failed: ${words} (HTTP ${status})`)
        await expect(page.getByTestId('upload-progress')).toHaveCount(0)

        // The next request on the same route: it works, and nothing was dialled again.
        await act(page)
        await expect.poll(said).toContain(`Uploaded ${NAME}`)
        expect(printer.received.map(r => r.bytes)).toEqual([SIZE, SIZE])
        expect(cloud.requests.filter(r => r === 'POST /server/files/upload')).toHaveLength(2)
        expect(await dialled()).toBe(1)
      })
    }

    test('a stream the printer stopped says so, and the relay is kept', async ({ page, open, account }) => {
      const { printer, said, dialled } = await onTheRelay(page, open, account)

      await printer.stopStream()
      await act(page)
      await expect.poll(said).toContain(`Upload of ${NAME} failed: sending stopped by peer: error 0`)
      await expect(page.getByTestId('upload-progress')).toHaveCount(0)

      await act(page)
      await expect.poll(said).toContain(`Uploaded ${NAME}`)
      expect(printer.received).toEqual([{ name: NAME, bytes: SIZE, same: true }])
      expect(await dialled()).toBe(1)
    })
  })
}
