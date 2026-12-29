/**
 * The e2e test, with what every page test needs:
 * - `models`: the fake model service's state for this test, already served;
 * - `account`: the fake console's state (the Muon3D account service), already served;
 * - `signedIn`: an option, false by default. `test.use({ signedIn: true })`
 *   starts the test with a stored session for the console's account;
 * - `open(path)`: Control at that page under the mock printer, loaded and
 *   past the splash.
 *
 *   test('…', async ({ page, models, open }) => { await open('/library?view=discover') })
 */
import { readFileSync } from 'node:fs'
import { test as base, expect, type BrowserContext, type Page, type Request } from '@playwright/test'
import { modelService, serveModels, type ModelServiceState } from './fakes/models'
import { consoleState, serveConsole, signIn, useConsole, type ConsoleState } from './fakes/console'
import { MOCK_PORT } from './ports'
import { cacheModules } from './module-cache'

/** The mock printer's page prefix: Control puts a printer's pages under its name. */
export const PRINTER = '/boxwood-367a'

interface Options {
  /** What the addresses of home networks do: `silent`, as where nobody holds them, or `own`, for a test with a network of its own. */
  homeNetwork: 'silent' | 'own';
  /**
   * Whether the page can draw WebGL. Off by default: with it on, every page that shows the overview or the G-code
   * preview draws the M1 model or the toolpath, and on a CI runner (software GL, two cores, two workers) that keeps
   * the main thread and both cores busy for seconds, so the app shell takes over 60 s to mount, and the page the
   * OTHER worker is loading starves too (KAN-2781). Control then draws its fallback, as in a browser without
   * WebGL. Specs that are about the 3D model, the stage or the toolpath ask for it with `test.use({ webgl: true })`.
   */
  webgl: boolean;
  signedIn: boolean;
  printerHosted: boolean;
}

interface Fixtures {
  /** Lets go of the requests that are still held (`homeNetwork`). */
  silentHome: () => void;
  printerAddress: void;
  lanPrintersFile: void;
  cpuThrottle: void;
  noWebgl: void;
  moduleCache: void;
  drainRoutes: void;
  models: ModelServiceState;
  account: ConsoleState;
  open: (path: string) => Promise<void>;
}

// unrouteAll removes the handlers before waiting. Some (wifi-join-6404) deliberately never
// answer, so let context teardown abort outstanding requests after a short grace period.
async function drainRoutes (target: Page | BrowserContext) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>(resolve => { timer = setTimeout(resolve, 5_000) })
  try {
    await Promise.race([target.unrouteAll({ behavior: 'wait' }), deadline])
  } finally {
    clearTimeout(timer)
  }
}

const HOME_NETWORKS = /^https?:\/\/(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.[\d.]+(?::\d+)?\//

export const test = base.extend<Options & Fixtures>({
  webgl: [!!process.env.E2E_WEBGL, { option: true }],
  homeNetwork: ['silent', { option: true }],
  signedIn: [false, { option: true }],
  // E2E_THROTTLE=4: run every page at 1/4 CPU speed (CDP), to reproduce a slow
  // CI runner locally. Off by default.
  cpuThrottle: [async ({ page }, use) => {
    const rate = Number(process.env.E2E_THROTTLE || 1)
    if (rate > 1) {
      const client = await page.context().newCDPSession(page)
      await client.send('Emulation.setCPUThrottlingRate', { rate })
    }
    await use()
  }, { auto: true }],
  printerHosted: [false, { option: true }],
  models: [async ({ page }, use) => {
    const state = modelService()
    await serveModels(page, state)
    await use(state)
  }, { auto: true }],
  // Control finds its printer from config.json: point it at this run's mock
  // only (localhost blacklisted, so it doesn't also probe :7125, where another
  // run's mock may be).
  moduleCache: [async ({ context, baseURL }, use) => {
    if (!process.env.E2E_NO_MODULE_CACHE) await cacheModules(context, new URL(baseURL!).origin)
    await use()
  }, { auto: true }],
  // Control reads muon/lan-printers.json (the printer's own file) while it starts, and the page does not start until that
  // read ends. Under e2e there is no such file: vite answers the unknown path with its html fallback, and when vite was
  // slow to answer it the page stayed on its splash for the whole wait (KAN-10103, jack-1110 after its reload). The file
  // is answered here, at once and from nowhere, as a printer with no discovery file would. A spec that wants printers
  // found this way routes the file itself (page routes come before this one).
  lanPrintersFile: [async ({ context }, use) => {
    // Read again at every search (KAN-14152), so one can still be out when the test ends: that is no failure of the test.
    await context.route('**/muon/lan-printers.json', route =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'no discovery file' }).catch(() => {}))
    await use()
  }, { auto: true }],
  // An address nobody holds says nothing, and so do these. The proxy (closed.ts) refuses it at once instead, and Control takes
  // a refusal for an answer: every home network was there, and its search went through all of them in seconds, over the
  // addresses the tests' own printers have (KAN-13784). A test's own routes come before this one.
  silentHome: [async ({ context, homeNetwork }, use) => {
    const held: Map<Request, () => void> = new Map()
    const letGo = (request: Request) => { held.get(request)?.(); held.delete(request) }
    if (homeNetwork === 'silent') {
      // The page gives them up itself, as it does with a real one.
      context.on('requestfailed', letGo)
      await context.route(HOME_NETWORKS, route => new Promise<void>(resolve => {
        held.set(route.request(), () => { route.abort().catch(() => {}).then(() => resolve()) })
      }))
    }
    await use(() => [...held.keys()].forEach(letGo))
  }, { auto: true }],
  noWebgl: [async ({ page, webgl }, use) => {
    if (!webgl) {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => unknown
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
          return /webgl/i.test(type) ? null : getContext.call(this, type, ...rest)
        } as typeof HTMLCanvasElement.prototype.getContext
        // Nor in a worker, where the live printer is drawn otherwise: without this its page draws, and finds no WebGL.
        delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen
      })
    }
    await use()
  }, { auto: true }],
  printerAddress: [async ({ page, printerHosted }, use) => {
    // Read from disk, not route.fetch()ed from vite: a fetch that vite resets under load (ECONNRESET, KAN-7298) throws out
    // of the handler, which leaves the request unanswered and page.goto waiting until the test is cut off.
    // vite serves public/config.json as is, so the file is what the page would have got.
    await page.route('**/config.json', async route => {
      const config = JSON.parse(readFileSync(new URL('../public/config.json', import.meta.url), 'utf8'))
      config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
      config.endpoints = [`http://localhost:${MOCK_PORT}`]
      // Only the printer-hosted Library tests change how Control is served;
      // every other test keeps the served config (hosted: false, localhost
      // blacklisted), which start-up depends on (src/init.ts).
      if (printerHosted) {
        config.hosted = false
        config.blacklist = config.blacklist.filter((host: string) => host !== 'localhost')
      }
      await route.fulfill({ json: config })
    })
    await use()
  }, { auto: true }],
  account: [async ({ page, signedIn }, use) => {
    const state = consoleState()
    await serveConsole(page, state)
    await useConsole(page)
    if (signedIn) await signIn(page)
    await use(state)
  }, { auto: true }],
  drainRoutes: [async ({ context, silentHome }, use) => {
    await use()
    silentHome()
    // route.fulfill({ response }) still needs the body held by the context after route.fetch().
    // Drain page handlers first so they can still fall back to context routes before disposal.
    await Promise.all(context.pages().map(drainRoutes))
    if (!context.isClosed()) await drainRoutes(context)
  }, { auto: true }],
  open: async ({ page }, use) => {
    await use(async (path: string) => {
      const printerPage = path.startsWith('/') && !path.startsWith(PRINTER) && !path.startsWith('/print')
      await page.goto(printerPage ? `${PRINTER}${path}` : path)
      await ready(page)
    })
  }
})

/** Past index.html's splash, with Control drawn. */
export async function ready (page: Page) {
  await expect(page.locator('.v-application')).toBeVisible({ timeout: 60_000 })
  // index.html's loader (#muon-loader) goes once the first route is drawn.
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
}

// The first scan adds a progress row above the cards until it finishes.
export async function waitForPrinterDiscovery (page: Page) {
  await page.evaluate(async () => {
    const { discoverPrinters } = await import(/* @vite-ignore */ '/src/services/muon-cloud/discovery.ts' as string)
    await discoverPrinters(false, { nearby: false })
  })
  await expect(page.getByTestId('printers-looking')).toHaveCount(0)
}

/** Go home within the app so the current printer connection and test fakes survive. */
export async function goToAllPrinters (page: Page) {
  const sheet = page.locator('.printer-switch__sheet.v-dialog--active')
  if (await sheet.isVisible()) {
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
  }
  if (new URL(page.url()).pathname !== '/') {
    const rail = page.getByTestId('rail-all-printers')
    const brand = page.getByTestId('header-brand')
    if (await rail.isVisible()) {
      await rail.click()
    } else if (await page.locator('.app-header--suite').isVisible()) {
      // The tab bar is only present once the printer is connected.
      await page.getByTestId('suite-selector').click()
      await page.getByTestId('suite-item-control').click()
    } else if (await brand.isVisible()) {
      await brand.click()
    } else {
      await page.getByTestId('printer-switch').click()
      await page.getByTestId('all-printers').click()
    }
  }
  await expect(sheet).toBeHidden()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/')
  const heading = page.getByRole('heading', { name: 'All printers', exact: true })
  const emptyHeading = page.getByTestId('printers-welcome').getByRole('heading', { name: 'No printers yet', exact: true })
  await expect(heading.or(emptyHeading)).toBeVisible()
}

export { expect }
