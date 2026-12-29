/**
 * KAN-5101 (Army demo, Thu 26 Nov: no internet). A laptop that has opened
 * Control once must work with the site unreachable: styled, with the 3D model.
 * Jack's field report, over Bluetooth with no internet: "the preview picture
 * glitches out and a lot of the styling hasn't loaded". The service worker had
 * precached only the app shell (KAN-525); every lazy chunk, stylesheet, image
 * and the M1 model were fetched on first use, so offline they were gone.
 *
 * The built app is served by this spec's own server, so "offline" is the site
 * really not answering (the server closes), while the mock printer on :7125
 * stays up as the printer does. Everything else on the internet is blocked
 * throughout. Run against a production build: see playwright.offline.config.ts.
 */
import fs from 'fs'
import http from 'http'
import path from 'path'
import { fileURLToPath } from 'url'
import type { AddressInfo, Socket } from 'net'
import { test, expect, type Page, type Response } from '@playwright/test'
import { MOCK_PORT } from '../ports'
import { isOffline } from '../../vite.config.startup'

const DIST = path.resolve(fileURLToPath(new URL('../..', import.meta.url)), process.env.OFFLINE_DIST || 'dist')
const PRINTER = '/boxwood-367a'
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.bin': 'application/octet-stream',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
}

function walk (dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? walk(path.join(dir, e.name), base)
    : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')])
}

/** The built site on a port of its own, which can be switched off. */
async function serveSite (served?: (bytes: number) => void) {
  const sockets = new Set<Socket>()
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent((req.url || '/').split('?')[0])
    let file = path.join(DIST, pathname)
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
    let body: Buffer | string = fs.readFileSync(file)
    // As e2e/fixtures.ts: Control finds its printer from config.json.
    if (pathname === '/config.json') {
      const config = JSON.parse(body.toString())
      config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
      config.endpoints = [`http://localhost:${MOCK_PORT}`]
      body = JSON.stringify(config)
    }
    served?.(Buffer.byteLength(body))
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' })
    res.end(body)
  })
  server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)) })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    off: () => new Promise<void>(resolve => { server.close(() => resolve()); sockets.forEach(s => s.destroy()) })
  }
}

/**
 * Same-origin files the page asked for that did not arrive. Not the site's
 * live answers, which no cache can give: /muon/lan-printers.json (the hosted
 * list of printers on the LAN) and /slicer/ (the slicer is its own deployment).
 */
const LIVE = /^\/(?:muon|slicer)\//
const isAsset = (url: string, origin: string) => url.startsWith(origin) && !LIVE.test(new URL(url).pathname)

function watchFailures (page: Page, origin: string) {
  const failed: string[] = []
  page.on('requestfailed', r => { // ERR_ABORTED is the page cancelling its own prefetch as it navigates on, not a file that was missing.
    if (isAsset(r.url(), origin) && r.failure()?.errorText !== 'net::ERR_ABORTED') failed.push(`${r.url()} ${r.failure()?.errorText}`)
  })
  page.on('response', (r: Response) => { if (isAsset(r.url(), origin) && r.status() >= 400) failed.push(`${r.url()} ${r.status()}`) })
  return failed
}

test('with the site unreachable, a visited Control is styled and draws the M1', async ({ page, context }) => {
  expect(fs.existsSync(path.join(DIST, 'sw.js')), `${DIST} is not a build: run npx vite build`).toBe(true)
  const site = await serveSite()
  // The internet is gone for the whole test; only the site (until it is switched off) and the printer answer.
  await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort('internetdisconnected'))

  // Online, once: the worker installs after the first paint, in idle time, and fetches the offline set.
  await page.goto(`${site.origin}${PRINTER}/`)
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 }).toBe(true)

  // Every file of the offline set is in the worker's cache before the site goes.
  const wanted = walk(DIST).filter(isOffline)
  expect(wanted.length).toBeGreaterThan(100)
  const missing = await page.evaluate(async files => {
    const names = (await caches.keys()).filter(n => n.includes('precache'))
    const out: string[] = []
    for (const f of files) {
      let hit = false
      for (const n of names) if (await (await caches.open(n)).match(`/${f}`, { ignoreSearch: true })) hit = true
      if (!hit) out.push(f)
    }
    return out
  }, wanted)
  expect(missing, 'files the app needs that the service worker did not precache').toEqual([])

  await site.off()
  const failed = watchFailures(page, site.origin)
  const models: string[] = []
  page.on('response', r => { if (/m1-look[^/]*\.bin$/.test(new URL(r.url()).pathname)) models.push(`${r.status()} ${r.fromServiceWorker()}`) })

  // Offline, every page the app has: loaded from the worker, styled, no file missing.
  for (const route of ['', '/jobs', '/control', '/history', '/settings']) {
    await page.goto(`${site.origin}${PRINTER}${route}`)
    await expect(page.locator('.v-application')).toBeVisible()
    await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
    const look = await page.evaluate(async () => {
      await document.fonts.ready
      const app = getComputedStyle(document.querySelector('.v-application')!)
      return {
        background: app.backgroundColor,
        family: app.fontFamily,
        loadedFonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
        erroredFonts: [...document.fonts].filter(f => f.status === 'error').map(f => f.family)
      }
    })
    const name = route || 'overview'
    expect(look.background, `${name} has its theme`).not.toBe('rgba(0, 0, 0, 0)')
    expect(look.family, `${name} uses the typeface`).toMatch(/Inter|Krona/)
    expect(look.loadedFonts.length, `${name} fonts`).toBeGreaterThan(0)
    expect(look.erroredFonts).toEqual([])
  }

  // The 3D view: the live M1 is drawn, from the cached model.
  await page.goto(`${site.origin}${PRINTER}/`)
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  expect(models.length).toBeGreaterThan(0)
  expect(models.every(m => m === '200 true')).toBe(true)
  // And it is painted: a picture with light and dark in it, not an empty canvas.
  const painted = await page.evaluate(() => {
    const small = Object.assign(document.createElement('canvas'), { width: 48, height: 40 }).getContext('2d')!
    small.drawImage(document.querySelector('.m1-live__canvas') as HTMLCanvasElement, 0, 0, 48, 40)
    const px = small.getImageData(0, 0, 48, 40).data
    const bright = Array.from({ length: px.length / 4 }, (_, i) => (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3)
    return { from: Math.min(...bright), to: Math.max(...bright), solid: px.filter((_, i) => i % 4 === 3).every(a => a === 255) }
  })
  expect(painted.solid).toBe(true)
  expect(painted.to - painted.from).toBeGreaterThan(40)
  expect(failed, 'same-origin requests that failed offline').toEqual([])
})

// Opt in with E2E_OPEN_PROBE=1, the offline config, --project=phone -g 'open probe'.
// Reuse its isolated mock and production site. Routing requests would turn off the HTTP cache.
if (process.env.E2E_OPEN_PROBE === '1') {
  test('open probe from a connected card to the printer and its plot', async ({ page }) => {
    const site = await serveSite()
    try {
      await page.goto(site.origin, { waitUntil: 'commit' })
      const card = page.locator('[data-tid^="home-card-open-"]').first()
      await expect(page.locator('#muon-loader')).toHaveCount(0)
      await card.click({ trial: true })
      const start = await page.evaluate(() => performance.now())
      await card.click()
      const target = page.getByRole('textbox', { name: /Hotend target/ }).first()
      await target.click({ trial: true })
      const metrics = await page.evaluate(start => {
        const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
        const extra = entries.filter(entry => entry.startTime >= start &&
          new URL(entry.name).origin === location.origin && /\.(js|css)$/.test(new URL(entry.name).pathname))
        return { ms: performance.now() - start, files: extra.length, decoded: extra.reduce((n, r) => n + r.decodedBodySize, 0) }
      }, start)
      console.log(JSON.stringify({ view: 'connected', ...metrics }))
      const plot = page.getByTestId('thermal-graph').first()
      await plot.scrollIntoViewIfNeeded()
      await expect(plot.locator('canvas').first()).toBeVisible()
      await expect(plot.locator('[data-val="extruder"]').first()).toContainText('°')
    } finally {
      await site.off()
    }
  })

  for (const [view, route] of [['list', '/'], ['printer', PRINTER + '/']] as const) {
    test(`open probe ${view}`, async ({ context }) => {
      // The server sees the worker's requests too, even when Resource Timing reports zero transfer.
      let siteRequests = 0
      let siteBytes = 0
      const site = await serveSite(bytes => { siteRequests++; siteBytes += bytes })
      const rate = Number(process.env.E2E_THROTTLE || 4)
      try {
        for (const visit of ['cold', 'warm']) {
          siteRequests = siteBytes = 0
          const page = await context.newPage()
          const client = await context.newCDPSession(page)
          await client.send('Emulation.setCPUThrottlingRate', { rate })
          await client.send('Performance.enable')
          await client.send('Network.enable')
          let pageWireBytes = 0
          client.on('Network.loadingFinished', event => { pageWireBytes += event.encodedDataLength })
          await page.addInitScript(() => performance.setResourceTimingBufferSize(2000))
          let requests = 0
          page.on('request', () => { requests++ })
          const frames = { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0 }
          page.on('websocket', socket => {
            socket.on('framesent', ({ payload }) => { frames.sent++; frames.sentBytes += Buffer.byteLength(payload) })
            socket.on('framereceived', ({ payload }) => { frames.received++; frames.receivedBytes += Buffer.byteLength(payload) })
          })
          await page.goto(site.origin + route, { waitUntil: 'commit' })
          const control = view === 'printer'
            ? page.getByRole('textbox', { name: /Hotend target/ }).first()
            : page.locator('[data-tid^="home-card-open-"]').first()
          await expect(control).toBeVisible()
          await expect(page.locator('#muon-loader')).toHaveCount(0)
          await control.click({ trial: true })
          const traffic = { started: requests, pageWireBytes, siteRequests, siteBytes, frames: { ...frames } }
          const timing = await page.evaluate(() => {
            const ms = performance.now()
            const entries = ['navigation', 'resource'].flatMap(t => performance.getEntriesByType(t)) as PerformanceResourceTiming[]
            const assets = entries.filter(r => new URL(r.name).origin === location.origin)
            const scripts = assets.filter(r => new URL(r.name).pathname.endsWith('.js'))
            return {
              ms,
              fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
              sameOriginFinished: assets.length,
              pageTransfer: assets.reduce((n, r) => n + r.transferSize, 0),
              decoded: assets.reduce((n, r) => n + r.decodedBodySize, 0),
              scripts: scripts.length,
              scriptBytes: scripts.reduce((n, r) => n + r.decodedBodySize, 0),
              controlled: !!navigator.serviceWorker.controller
            }
          })
          const { metrics } = await client.send('Performance.getMetrics')
          const cpu = metrics.filter(m => /^(V8Compile|Script|Task)Duration$/.test(m.name))
          console.log(JSON.stringify({ view, visit, rate, ...traffic, ...timing, cpuSeconds: Object.fromEntries(cpu.map(m => [m.name, m.value])) }))
          if (visit === 'warm') expect(timing.controlled).toBe(true)
          await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
          await page.close()
        }
      } finally {
        await site.off()
      }
    })
  }
}
