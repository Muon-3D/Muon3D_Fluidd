// Run with playwright.offline.config.ts after the Control production build.
import { readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve, sep, extname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test as base, type Page } from '@playwright/test'
import { MOCK_PORT } from '../ports'
import { PRINTER } from '../fixtures'

const dist = resolve(process.env.OFFLINE_DIST || 'dist')
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml'
}

interface Site {
  url: string
  targets: Record<string, string>
  documents: number
  configs: number
  hold: string
  repeat: boolean
  release: () => void
}

const test = base.extend<{ site: Site }>({
  site: async ({ page }, use) => {
    const html = readFileSync(resolve(dist, 'index.html'), 'utf8')
    const targets: Record<string, string> = {
      entry: /var ENTRY = "([^"]+)"/.exec(html)![1],
      main: /href="(\/assets\/main-[^"]+\.js)"/.exec(html)![1],
      style: /var CSS = \["([^"]+)"/.exec(html)![1]
    }
    const held: (() => void)[] = []
    const site = { url: '', targets, hold: '', repeat: false, documents: 0, configs: 0, release: () => held.splice(0).forEach(send => send()) }
    const server = createServer((req, res) => {
      const path = req.url!.split('?')[0]
      if (path === '/download') {
        res.writeHead(200, { 'Content-Disposition': 'attachment', 'Content-Type': 'text/plain' }).end('test')
        return
      }
      if (path === '/away') {
        res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Away</title>')
        return
      }
      const document = path === PRINTER
      if (document) site.documents++
      const file = resolve(dist, document ? 'index.html' : '.' + path)
      if (!file.startsWith(dist + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
        res.writeHead(404).end()
        return
      }
      const bytes = readFileSync(file)
      if (path === '/config.json') {
        site.configs++
        const config = JSON.parse(bytes.toString())
        config.blacklist.push('localhost')
        config.endpoints = [`http://localhost:${MOCK_PORT}`]
        if ((site.hold === 'headers' || site.hold === 'body') && (site.repeat || site.configs === 1)) {
          if (site.hold === 'body') res.writeHead(200, { 'Content-Type': 'application/json' }).write('{')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(config))
        return
      }
      const send = () => {
        if (!res.destroyed) res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Content-Encoding': 'gzip' }).end(gzipSync(bytes))
      }
      if (path === targets[site.hold] && (site.repeat || site.documents === 1)) held.push(send)
      else send()
    })
    server.listen(0, 'localhost')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing test port')
    site.url = `http://localhost:${address.port}${PRINTER}`
    try {
      await use(site)
    } finally {
      await page.close()
      server.close()
      server.closeAllConnections()
    }
  }
})

test.use({ serviceWorkers: 'block' })

// The fake clock returns an empty Resource Timing list. Observe the same real
// link loads as the watchdog, including those that beat the inline bootstrap.
type ObservedWindow = typeof window & { loadedHints: WeakSet<HTMLLinkElement> }

async function observeHints (page: Page) {
  await page.addInitScript(() => {
    const loadedHints = new WeakSet<HTMLLinkElement>()
    Object.assign(window, { loadedHints })
    document.addEventListener('load', event => {
      if (event.target instanceof HTMLLinkElement) loadedHints.add(event.target)
    }, true)
  })
}

// fastForward moves overdue timers to the end of the jump. A real completion
// during that jump could otherwise give the watchdog a fresh minute there.
async function waitForFiles (page: Page, site: Site, held: string[]) {
  await page.waitForFunction(() => window.muonStartup?.pending())
  await expect.poll(() => page.evaluate(() => {
    const hints = document.head.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"], link[rel="preload"]')
    return Array.from(hints)
      .filter(link => !(window as ObservedWindow).loadedHints.has(link))
      .map(link => new URL(link.href).pathname)
      .sort()
  })).toEqual(held.map(key => site.targets[key]).sort())
  await page.evaluate(async () => { await window.__muonHostConfig })
  if (!held.includes('style')) await page.evaluate(() => window.muonAppMayStart)
}

for (const part of ['headers', 'body']) {
  test(`config with stalled ${part} uses one fallback in the same document`, async ({ page, site }) => {
    site.hold = part
    await page.goto(site.url, { waitUntil: 'commit' })
    await expect(page.getByTestId('header-stop')).toBeVisible()
    expect(site.configs).toBe(2)
    expect(site.documents).toBe(1)
  })
}

test('a stalled fallback asks for a press without mounting', async ({ site, page }) => {
  site.hold = 'body'
  site.repeat = true
  await page.goto(site.url, { waitUntil: 'commit' })
  await expect(page.locator('#muon-loader')).toHaveClass(/muon-loader--failed/)
  await expect(page.getByRole('link', { name: 'Load again' })).toBeVisible()
  await expect(page.locator('.v-application')).toHaveCount(0)
  expect(site.configs).toBe(2)
  expect(site.documents).toBe(1)
})

for (const asset of ['entry', 'main', 'style']) {
  test(`one held ${asset} reloads once and hands off`, async ({ site, page }) => {
    site.hold = asset
    await observeHints(page)
    await page.clock.install()
    await page.goto(site.url, { waitUntil: 'commit' })
    await waitForFiles(page, site, [asset])
    await page.clock.fastForward(120_001)
    await expect(page.getByTestId('header-stop')).toBeVisible()
    await expect(page.locator('#muon-loader')).toHaveCount(0)
    await page.clock.fastForward(120_001)
    expect(site.documents).toBe(2)
    await expect(page.getByTestId('header-stop')).toBeVisible()
  })
}

async function expectLateHandoff (page: Page, site: Site, documents: number) {
  await expect(page.getByTestId('header-stop')).toBeVisible()
  await expect(page.locator('#muon-loader, .muon-stuck')).toHaveCount(0)
  await page.clock.fastForward(120_001)
  await expect(page.locator('.v-application')).toHaveCount(1)
  await expect(page.getByTestId('header-stop')).toBeVisible()
  await expect(page.locator('#muon-loader, .muon-stuck')).toHaveCount(0)
  expect(site.documents).toBe(documents)
}

test('a download link leaves late main free to mount in the same document', async ({ page, site }) => {
  site.hold = 'main'
  await observeHints(page)
  await page.clock.install()
  await page.goto(site.url, { waitUntil: 'commit' })
  await waitForFiles(page, site, ['main'])
  const download = page.waitForEvent('download')
  await page.evaluate(() => {
    window.addEventListener('beforeunload', () => {
      document.documentElement.dataset.pending = String(window.muonStartup?.pending())
    })
    // Only the response reveals that the navigation is a download.
    const link = document.createElement('a')
    link.href = '/download'
    document.body.appendChild(link).click()
  })
  expect(await (await download).failure()).toBeNull()
  await expect(page.locator('html')).toHaveAttribute('data-pending', 'true')
  expect(await page.evaluate(() => window.muonStartup?.pending())).toBe(true)
  site.release()
  await expectLateHandoff(page, site, 1)
})

// Playwright disables Chromium's back-forward cache by default.
const cacheTest = test.extend({
  launchOptions: async ({ launchOptions }, use) => {
    // The headless shell keeps no page for Back; the full browser does.
    await use({ ...launchOptions, channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] })
  }
})

cacheTest('a back-forward cache return resumes startup in the original document', async ({ page, site }) => {
  site.hold = 'entry'
  await observeHints(page)
  await page.goto(site.url, { waitUntil: 'commit' })
  await waitForFiles(page, site, ['entry'])
  // Let the network finish so the page is cacheable. Release main on restoration.
  await page.evaluate(() => {
    const state = document.documentElement.dataset
    const pending = () => String(window.muonStartup?.pending())
    window.addEventListener('beforeunload', () => { state.leaving = pending() })
    window.addEventListener('pagehide', () => { state.hiddenPending = pending() })
    window.muonAppMayStart = new Promise(resolve => {
      window.addEventListener('pageshow', event => {
        if (!event.persisted) return
        state.restored = pending()
        resolve()
      })
    })
  })
  site.release()
  await page.waitForLoadState('networkidle')
  expect(await page.evaluate(() => window.muonStartup?.pending())).toBe(true)
  await page.goto(new URL('/away', site.url).href)
  await page.goBack({ waitUntil: 'commit' })
  await expect(page.locator('html')).toHaveAttribute('data-restored', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-leaving', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-hidden-pending', 'false')
  await expect(page.getByTestId('header-stop')).toBeVisible()
  await expect(page.locator('.v-application')).toHaveCount(1)
  await expect(page.locator('#muon-loader, .muon-stuck')).toHaveCount(0)
  expect(site.documents).toBe(1)
})

for (const loss of ['storage off', 'second loss', 'press', 'offline indication']) {
  test(`${loss} offers retry until late main takes over`, async ({ page, site }) => {
    site.hold = 'main'
    site.repeat = true
    await observeHints(page)
    if (loss === 'storage off') await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', { get () { throw Error('disabled') } }))
    await page.clock.install()
    await page.goto(site.url, { waitUntil: 'commit' })
    const attempts = loss === 'second loss' ? 2 : 1
    for (let i = 1; i <= attempts; i++) {
      await expect.poll(() => site.documents).toBe(i)
      await waitForFiles(page, site, ['main'])
      if (loss === 'press') await page.keyboard.press('Shift')
      if (loss === 'offline indication') {
        // Keep the held response deliverable, as with an offline cache hit.
        await page.evaluate(() => {
          Object.defineProperty(navigator, 'onLine', { value: false })
          window.dispatchEvent(new Event('offline'))
        })
        await expect(page.locator('.muon-stuck__offline')).toBeVisible()
      }
      await page.clock.fastForward(120_001)
    }
    await expect(page.locator('#muon-loader')).toHaveClass(/muon-loader--failed/)
    await expect(page.getByRole('link', { name: 'Load again' })).toBeVisible()
    await expect(page.locator('.v-application')).toHaveCount(0)
    const arrived = page.waitForResponse(response => /\/assets\/main-.*\.js$/.test(response.url()))
    site.release()
    await (await arrived).finished()
    await page.waitForFunction(() => !!window.muonStartup?.leave)
    await expectLateHandoff(page, site, attempts)
  })
}

for (const held of ['entry', 'style']) {
  test(`a late ${held} still gates main after a press`, async ({ page, site }) => {
    site.hold = held
    await observeHints(page)
    await page.clock.install()
    await page.goto(site.url, { waitUntil: 'commit' })
    await waitForFiles(page, site, [held])
    await page.keyboard.press('Shift')
    await page.clock.fastForward(61_000)
    await expect(page.locator('#muon-loader')).toHaveClass(/muon-loader--failed/)
    await expect(page.locator('.v-application')).toHaveCount(0)
    expect(await page.evaluate(() => !!window.muonStartup?.leave)).toBe(false)
    site.release()
    await expectLateHandoff(page, site, 1)
  })
}

test('a failed entry stylesheet still lets the header stop mount', async ({ page, site }) => {
  let failures = 0
  await page.route(url => url.pathname === site.targets.style, async route => {
    failures++
    await route.abort()
  })
  await page.clock.install()
  await page.goto(site.url, { waitUntil: 'commit' })
  await expectLateHandoff(page, site, 1)
  expect(failures).toBeGreaterThan(0)
})

test('late main wins during worker refresh before navigation', async ({ page, site }) => {
  site.hold = 'main'
  await observeHints(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator.serviceWorker, 'getRegistrations', {
      value: () => new Promise(() => {})
    })
  })
  await page.clock.install()
  await page.goto(site.url, { waitUntil: 'commit' })
  await waitForFiles(page, site, ['main'])
  // Hold the worker deadline still while real bytes reach the entry.
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 61_000)))
  expect(await page.evaluate(() => sessionStorage.getItem('muon.assetReload'))).toBeTruthy()
  site.release()
  await expect.poll(() => page.evaluate(() => !!window.muonStartup?.leave)).toBe(true)
  await page.clock.fastForward(3000)
  await page.clock.resume()
  await expectLateHandoff(page, site, 1)
  expect(await page.evaluate(() => sessionStorage.getItem('muon.startupReload'))).toBeNull()
})

test('cold load on a slow link records paint, transfer and time to the header stop', async ({ site, page }, info) => {
  const client = await page.context().newCDPSession(page)
  await client.send('Network.enable')
  await client.send('Network.emulateNetworkConditions', {
    offline: false, latency: 400, downloadThroughput: 256_000 / 8, uploadThroughput: 128_000 / 8
  })
  await client.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.goto(site.url, { waitUntil: 'commit' })
  await page.getByTestId('header-stop').waitFor({ state: 'visible', timeout: 120_000 })
  const data = await page.evaluate(() => ({
    elapsedMs: performance.now(),
    paint: performance.getEntriesByType('paint').map(e => e.toJSON()),
    resources: performance.getEntriesByType('resource').map(e => {
      const r = e as PerformanceResourceTiming
      return { type: r.initiatorType, bytes: r.encodedBodySize, endMs: r.responseEnd }
    })
  }))
  await info.attach('cold-load', { body: JSON.stringify(data), contentType: 'application/json' })
  expect(site.documents).toBe(1)
  expect(data.elapsedMs).toBeLessThan(120_000)
})

test('successive real files keep a single startup alive past two minutes', async ({ site, page }) => {
  site.hold = 'main'
  await observeHints(page)
  await page.clock.install()
  const { entry, style } = site.targets
  const hold = async (path: string) => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route(url => url.pathname === path, async route => {
      await gate
      await route.continue()
    })
    return release
  }
  const releaseEntry = await hold(entry)
  const releaseStyle = await hold(style)
  await page.goto(site.url, { waitUntil: 'commit' })
  await waitForFiles(page, site, ['entry', 'style', 'main'])
  await page.clock.fastForward(45_000)
  const arrived = page.waitForResponse(response => new URL(response.url()).pathname === entry)
  releaseEntry()
  await (await arrived).finished()
  await waitForFiles(page, site, ['style', 'main'])
  await page.clock.fastForward(45_000)
  releaseStyle()
  await waitForFiles(page, site, ['main'])
  await page.clock.fastForward(45_000)
  expect(await page.evaluate(() => window.muonStartup?.pending())).toBe(true)
  site.release()
  await expect(page.getByTestId('header-stop')).toBeVisible()
  expect(site.documents).toBe(1)
})

test('pressing the guidance leaves it readable and keeps manual retry working', async ({ site, page }) => {
  site.hold = 'main'
  await page.clock.install()
  await page.goto(site.url, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.muonStartup?.pending())
  // CSS animations have their own clock. Press the first advice before the link appears.
  await page.locator('.muon-stuck').evaluate(el => {
    for (const animation of el.getAnimations({ subtree: true })) {
      animation.pause()
      animation.currentTime = 9000
    }
  })
  await page.locator('.muon-stuck__early').click()
  await page.clock.fastForward(60_001)
  await expect(page.locator('#muon-loader')).toHaveClass(/muon-loader--failed/)
  await expect(page.locator('.muon-stuck__late')).toBeInViewport({ ratio: 1 })
  expect(site.documents).toBe(1)
  await page.getByRole('link', { name: 'Load again' }).click()
  await expect(page.getByTestId('header-stop')).toBeVisible()
  expect(site.documents).toBe(2)
})

test('going offline retains the guidance with an explicit offline message', async ({ site, page, context }) => {
  site.hold = 'main'
  await page.clock.install()
  await page.goto(site.url, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.muonStartup?.pending())
  await context.setOffline(true)
  const notice = page.locator('.muon-stuck__offline')
  await expect(notice).toBeVisible()
  await page.clock.fastForward(60_001)
  await expect(page.locator('#muon-loader')).toHaveClass(/muon-loader--failed/)
  await expect(notice).toContainText('offline')
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.muon-stuck__late')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('link', { name: 'Load again' })).toBeVisible()
  await context.setOffline(false)
  await expect(notice).toBeHidden()
  expect(site.documents).toBe(1)
})
