/**
 * Serves vite's modules from memory after the first test of a worker has loaded them.
 *
 * Why (KAN-2781): under e2e vite serves Control unbundled, about 880 requests per page load, and every test is a
 * fresh browser context with an empty HTTP cache, so each test fetches and (for vite) serves all of them again.
 * Measured on two cores, one worker, nothing else running: 6 to 12 s per page. On a CI runner with two workers, vite,
 * the mock printer and the browsers on the same two cores, that grows to the 60 s `ready()` waits for `.v-application`.
 * HMR is off under e2e (vite.config.ts), so a module never changes during a run and caching it is safe. Only GETs for
 * modules and static assets under vite's own paths are cached; the mock printer, the fakes and config.json are not.
 */
import type { BrowserContext, Route } from '@playwright/test'

interface Entry { status: number; headers: Record<string, string>; body: Buffer }
const cache = new Map<string, Entry>()

/** Firefox forwards the hosted page's Host too. Only Vite should see the local host (KAN-13772). */
export function fetchHosted (route: Route, url: string) {
  return route.fetch({ url, headers: { ...route.request().headers(), host: new URL(url).host }, maxRetries: 3 })
}

/** What vite serves from source: never an API call, never config.json. */
const MODULE = /^\/(src\/|node_modules\/|@vite\/|@fs\/|@id\/|assets\/|fonts\/|img\/)|\.(css|svg|woff2?|png|webp|bin)(\?|$)/

/** True for a path (with its query) that vite serves from source, so `cacheModules` answers it. */
export function isModule (pathAndSearch: string) {
  return MODULE.test(pathAndSearch)
}

/**
 * `as` is for a page served under another origin than vite's (a hosted https origin whose requests a spec proxies to
 * vite): its module requests are asked of `origin` and share the cache, keyed by vite's URL. A spec's own page.route
 * for that origin must `route.fallback()` those requests, or it answers them first, uncached (KAN-9272).
 */
export async function cacheModules (context: BrowserContext, origin: string, as = origin) {
  await context.route(url => url.origin === as && MODULE.test(url.pathname + url.search), async route => {
    try {
      const request = route.request()
      if (request.method() !== 'GET') return await route.fallback()
      const url = new URL(request.url())
      const key = `${origin}${url.pathname}${url.search}`
      const hit = cache.get(key)
      if (hit) return await route.fulfill(hit)
      // A reset connection (vite busy) is not this test's failure: let the browser ask vite itself, uncached.
      // (For a page under another origin there is no such second route: the browser would ask the hosted name.)
      const response = await (as === origin ? route.fetch({ url: key }) : fetchHosted(route, key)).catch(() => null)
      if (!response) return await route.fallback()
      if (response.status() !== 200) return await route.fulfill({ response })
      const entry = { status: response.status(), headers: response.headers(), body: await response.body() }
      cache.set(key, entry)
      return await route.fulfill(entry)
    } catch {
      // The test ended (its page or context closed) while this module was in flight: the fetched response is
      // disposed and the route can't be answered. That is teardown, not the test's failure, so it must not throw
      // out of the handler (it did: "apiResponse.body: Response has been disposed", 14 Nov, after #437).
      await route.fallback().catch(() => {})
    }
  })
}
