import { existsSync, readFileSync } from 'node:fs'
/**
 * KAN-4812 part 3: the printer's screen in Control follows the real panel, and Control's navigation reaches it.
 *
 * Jack, 19 Nov: what happens on the panel shows in Control, and what Control does shows on the panel. The printer
 * publishes one panel state (GET /server/muon/panel/state and the websocket's notify_muon_panel_state) and takes
 * POST /server/muon/panel/navigate. Here a fake printer state machine plays that; a stub page plays MuonUI's embed
 * (it is not in this repo). The stub speaks protocol version 2 and records every message the port delivers.
 *
 * - A change on the "panel" reaches the embed, with no polling while the websocket works.
 * - The embed's navigate reaches the fake with the seq Control last saw; the fake's echo comes back.
 * - A stale seq (409) re-syncs; a busy panel (423) says so in words; no endpoint says "Live screen needs a printer update."
 * - Negative control: an embed that said version 1 gets no panel messages.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS, type PrinterHandle } from './printer'

test.use({ webgl: true })

const GPU = process.platform === 'win32'
// Only on a GPU host: an empty launchOptions override still puts the file in its own worker bucket, and Playwright shards bucket by bucket (KAN-4847, KAN-5192).
if (GPU) test.use({ launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } })
test.beforeEach(async ({ page }) => {
  if (!GPU) await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
})

const stub = (version: number) => `<!doctype html><html><body><script>
  window.results = []
  window.addEventListener('message', e => {
    if (e.source !== window.parent || !e.data) return
    if (e.data.type === 'muon-panel-port') {
      const port = e.ports[0]
      window.port = port
      port.onmessage = m => { window.results.push(m.data); window.parent.postMessage({ type: 'stub-results', results: window.results }, '*') }
    } else if (e.data.type === 'stub-do' && window.port) window.port.postMessage(e.data.msg)
  })
  window.parent.postMessage({ type: 'muon-panel-hello', version: ${version}, pressNeedsTarget: true }, '*')
</script></body></html>`

type Panel = { seq: number, screen: string, params: Record<string, unknown>, modal: { id: string, step?: number } | null, busy: boolean, updated_at: number }
type Seen = { id?: number, ok?: boolean, error?: { message: string, status?: number }, result?: { seq: number | null }, kind?: string, supported?: boolean, state?: Panel | null }

/** The printer's panel as a state machine: what it is on, who asked it to move, and how often it was read. */
async function fakePanel (page: Page, printer: PrinterHandle, options: { supported?: boolean } = {}) {
  const supported = options.supported ?? true
  const f = {
    state: { seq: 1, screen: 'home', params: {}, modal: null, busy: false, updated_at: 1 } as Panel,
    gets: 0,
    posts: [] as Array<Record<string, unknown>>,
    /** The panel changed on the printer (someone touched it); `push` false: the websocket has not told Control yet. */
    set (patch: Partial<Panel>, push = true) {
      f.state = { ...f.state, ...patch, seq: f.state.seq + 1, updated_at: f.state.updated_at + 1 }
      if (push) printer.notify('notify_muon_panel_state', f.state)
    }
  }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await page.route(url => url.pathname === '/server/muon/panel/state' || url.pathname === '/server/muon/panel/navigate', async route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const path = new URL(req.url()).pathname
    if (!supported) return route.fulfill({ status: 404, headers: cors, json: { error: { message: 'Not Found' } } })
    if (path.endsWith('/state')) {
      f.gets++
      return route.fulfill({ status: 200, headers: cors, json: { result: f.state } })
    }
    const body = req.postDataJSON() as { screen: string, params?: Record<string, unknown>, if_seq?: number }
    f.posts.push(body)
    if (body.if_seq !== undefined && body.if_seq !== f.state.seq) return route.fulfill({ status: 409, headers: cors, json: { reason: 'stale_seq', seq: f.state.seq } })
    if (body.screen === 'access') return route.fulfill({ status: 403, headers: cors, json: { reason: 'owner_only' } })
    if (f.state.modal) return route.fulfill({ status: 423, headers: cors, json: { reason: 'modal' } })
    f.set({ screen: body.screen, params: body.params ?? {} })
    return route.fulfill({ status: 200, headers: cors, json: { result: { seq: f.state.seq } } })
  })
  return f
}

async function openScreen (page: Page, open: (path: string) => Promise<unknown>, embedVersion: number, options: { supported?: boolean } = {}) {
  await page.addInitScript(() => {
    window.addEventListener('message', e => {
      if (e.data?.type === 'stub-results') (window as unknown as { stubResults: unknown }).stubResults = e.data.results
    })
  })
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.info'] = { state: 'ready', state_message: 'Printer is ready', hostname: 'm1' }
  await page.route('**/panel/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: stub(embedVersion) }))
  const panel = await fakePanel(page, printer, options)
  await open('/')
  await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  await expect(page.getByTestId('m1-parts')).toBeAttached()
  const chip = page.getByTestId('m1-part-screen')
  await chip.focus()
  await chip.press('Enter')
  await expect(page.getByTestId('m1-screen')).toHaveAttribute('data-phase', 'open')
  return { printer, panel }
}

const seen = (page: Page) => page.evaluate(() => (window as unknown as { stubResults?: Seen[] }).stubResults ?? [])
const states = async (page: Page) => (await seen(page)).filter(m => m.kind === 'panel-state')
const lastState = async (page: Page) => (await states(page)).at(-1)

/** The embed asks to navigate, as the stub does for MuonUI. */
const navigate = (page: Page, id: number, screen: string) => page.evaluate(([i, s]) => {
  const frame = document.querySelector('[data-tid="m1-screen-frame"]') as HTMLIFrameElement
  frame.contentWindow?.postMessage({ type: 'stub-do', msg: { id: i, kind: 'navigate', screen: s } }, '*')
}, [id, screen] as const)

const answer = async (page: Page, id: number) => (await seen(page)).find(m => m.id === id)

test('the panel moves on the printer, the embed gets it; the embed navigates, the printer follows; nothing polls', async ({ page, open }) => {
  test.slow()
  const { panel } = await openScreen(page, open, 2)
  await expect.poll(async () => (await lastState(page))?.state?.screen, { timeout: 60_000 }).toBe('home')
  expect((await lastState(page))?.supported).toBe(true)

  panel.set({ screen: 'move', params: { tab: 'jog' } })
  await expect.poll(async () => (await lastState(page))?.state).toMatchObject({ screen: 'move', params: { tab: 'jog' }, seq: 2 })

  await navigate(page, 41, 'heat')
  await expect.poll(() => answer(page, 41)).toMatchObject({ ok: true })
  expect(panel.posts).toEqual([{ screen: 'heat', if_seq: 2 }])
  // The printer's echo is what the embed shows.
  await expect.poll(async () => (await lastState(page))?.state).toMatchObject({ screen: 'heat', seq: 3 })

  // The websocket works, so the state was read once (on opening) and never polled.
  await page.waitForTimeout(5000)
  expect(panel.gets).toBe(1)
})

test('a stale seq re-syncs the embed; a busy panel says why in words', async ({ page, open }) => {
  test.slow()
  const { panel } = await openScreen(page, open, 2)
  await expect.poll(async () => (await lastState(page))?.state?.seq, { timeout: 60_000 }).toBe(1)

  // Someone touched the panel and the websocket has not told Control yet: Control's seq is stale.
  panel.set({ screen: 'files' }, false)
  await navigate(page, 51, 'heat')
  await expect.poll(() => answer(page, 51)).toMatchObject({ ok: false, error: { status: 409 } })
  await expect.poll(async () => (await lastState(page))?.state).toMatchObject({ screen: 'files', seq: 2 })

  panel.set({ modal: { id: 'filament-load', step: 2 } })
  await navigate(page, 52, 'heat')
  await expect.poll(() => answer(page, 52)).toMatchObject({ ok: false, error: { status: 423, message: "The printer's screen is busy with filament load" } })
  expect(panel.state.screen).toBe('files')

  // An owner-only screen is refused in words, and Control does not re-read.
  const reads = panel.gets
  await navigate(page, 53, 'access')
  await expect.poll(() => answer(page, 53)).toMatchObject({ ok: false, error: { status: 403, message: "Only the printer's owner can open that screen" } })
  expect(panel.gets).toBe(reads)
})

test('a printer without the panel endpoint keeps today\'s screen and says "Live screen needs a printer update."', async ({ page, open }) => {
  test.slow()
  const { panel } = await openScreen(page, open, 2, { supported: false })
  await expect(page.getByTestId('m1-screen-live-note')).toHaveText('Live screen needs a printer update.', { timeout: 60_000 })
  await expect(page.getByTestId('m1-screen-frame')).toBeAttached()
  expect(await lastState(page)).toMatchObject({ supported: false, state: null })
  await navigate(page, 61, 'heat')
  await expect.poll(() => answer(page, 61)).toMatchObject({ ok: false, error: { status: 404, message: 'Live screen needs a printer update.' } })
  expect(panel.posts).toEqual([])
})

// Negative control: an embed that only knows version 1 is still served, and is sent nothing it does not know.
test('an older (version 1) embed still loads and gets no panel messages', async ({ page, open }) => {
  test.slow()
  const { panel } = await openScreen(page, open, 1)
  await expect(page.getByTestId('m1-screen-frame')).toBeAttached()
  panel.set({ screen: 'move' })
  await page.waitForTimeout(3000)
  expect(await states(page)).toEqual([])
  expect(panel.gets).toBe(0)
  await expect(page.getByTestId('m1-screen-live-note')).toHaveCount(0)
})

// Build the companion with npm run build:embed in ../MuonUI, or supply MUON_PANEL_HTML.
test('real panel follows focus, draws Finish setup and sends wheel focus back while aligned', async ({ page, open, isMobile }) => {
  const html = process.env.MUON_PANEL_HTML ?? '../MuonUI/dist-embed/index.html'
  test.skip(!process.env.MUON_PANEL_HTML && !existsSync(html), 'Requires the MuonUI embed build')
  test.slow()
  // Observe what the production canvas actually draws, including the clipboard tick path.
  await page.addInitScript(() => {
    if (window === window.top) return
    const tick = new WeakSet<Path2D>()
    window.Path2D = class extends Path2D {
      constructor (d?: string | Path2D) {
        super(d)
        if (typeof d === 'string' && d.includes('M8 10l2 2 5-5')) tick.add(this)
      }
      addPath (p: Path2D, transform?: DOMMatrix2DInit) {
        if (tick.has(p)) tick.add(this)
        super.addPath(p, transform)
      }
    }
    const proto = CanvasRenderingContext2D.prototype
    const { fillText, stroke } = proto
    proto.fillText = function (text, x, y, width) {
      if (['Print', 'Heat', 'Move', 'Finish setup', 'System'].includes(text) && this.globalAlpha > 0.8) this.canvas.dataset.focus = text
      fillText.call(this, text, x, y, width)
    }
    proto.stroke = function (path?: Path2D) {
      if (path && tick.has(path) && this.globalAlpha > 0) this.canvas.dataset.setupIcon = 'drawn'
      if (path) stroke.call(this, path)
      else Reflect.apply(stroke, this, [])
    }
  })
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.info'] = { state: 'ready', state_message: 'Printer is ready', hostname: 'm1' }
  const panel = await fakePanel(page, printer)
  panel.set({ params: { cursor: 1, setup: false, usb: false } }, false)
  const body = readFileSync(html, 'utf8')
  await page.route('**/panel/index.html', route => route.fulfill({ contentType: 'text/html', body }))
  await open('/')
  await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  await page.getByTestId('m1-part-screen').press('Enter')
  const frame = page.getByTestId('m1-screen-frame')
  const canvas = frame.contentFrame().locator('canvas').first()
  const aligned = () => expect.poll(() => frame.evaluate(el => {
    const screen = el.closest('[data-tid="m1-screen"]')!
    const circle = (screen as any).__vue__.viewer.screenCircle()
    const rect = el.getBoundingClientRect()
    const stage = screen.getBoundingClientRect()
    return Math.max(Math.abs(rect.x + rect.width / 2 - stage.x - circle.x),
      Math.abs(rect.y + rect.height / 2 - stage.y - circle.y),
      Math.abs(rect.width - 2 * circle.r), Math.abs(rect.height - 2 * circle.r))
  })).toBeLessThan(2)
  await expect(canvas).toHaveAttribute('data-focus', 'Heat', { timeout: 30_000 })
  await aligned()
  const focus = (setup: boolean) => panel.set({ params: { cursor: 5, setup, usb: false } })
  focus(false)
  await expect(canvas).toHaveAttribute('data-focus', 'System')
  await expect(canvas).not.toHaveAttribute('data-setup-icon', 'drawn')
  focus(true)
  await expect(canvas).toHaveAttribute('data-focus', 'Finish setup')
  await expect(canvas).toHaveAttribute('data-setup-icon', 'drawn')
  focus(false)
  await expect(canvas).toHaveAttribute('data-focus', 'System')
  panel.set({ params: { cursor: 1, setup: false, usb: false } })
  await expect(canvas).toHaveAttribute('data-focus', 'Heat')
  // A build that does not yet say it takes presses only where aimed is view only in Control: no wheel reaches it (KAN-13515).
  const takesInput = body.includes('pressNeedsTarget')
  const focusNow = takesInput ? 'Move' : 'Heat'
  // Wheel over Control's strip so the event must cross the port to reach the embed.
  const exit = page.getByTestId('m1-screen-done')
  if (isMobile) {
    // Touch emulation has no mouse hover target. Dispatch the same bubbling wheel on the strip.
    await exit.dispatchEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })
  } else {
    await exit.hover()
    await page.mouse.wheel(0, 100)
  }
  if (takesInput) await expect.poll(() => panel.posts).toEqual([{ screen: 'home', params: { cursor: 2 }, if_seq: 6 }])
  else expect(panel.posts).toEqual([])
  await expect(canvas).toHaveAttribute('data-focus', focusNow)
  printer.report({ extruder: { temperature: 40, target: 200 }, idle_timeout: { state: 'Printing' } })
  await expect(page.locator('[data-tile="hotend"]')).toHaveClass(/ht--heating/)
  await aligned()
  const stageWidth = () => page.getByTestId('m1-screen').evaluate(el => el.clientWidth)
  const before = await stageWidth()
  await page.setViewportSize({ width: 1050, height: 780 })
  await expect.poll(stageWidth).not.toBe(before)
  await aligned()
  await expect(canvas).toHaveAttribute('data-focus', focusNow)
  expect(panel.gets).toBe(1)
})
