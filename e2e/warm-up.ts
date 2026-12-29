/**
 * One page of each server alone, before the tests' own (KAN-14243), as global-setup.ts does it for the main run. A page
 * server that has just started builds every file at its first request, some of several megabytes, and stands still for a
 * second or two meanwhile. With three pages asking at once, connections were cut in the middle of a file (ECONNRESET in
 * the server's log as in the browser), and the page stayed on its loading screen: 10 of 120 starts, 0 of 120 with this.
 */
import { chromium, type FullConfig } from '@playwright/test'
import { closed } from './closed'

const WARMUP_TIMEOUT_MS = 240_000

export default async function warmUp (config: FullConfig) {
  const servers = new Set(config.projects.map(project => project.use.baseURL as string))
  // Started by hand, so it has nothing from the config.
  const browser = await chromium.launch({ proxy: closed() })
  try {
    for (const server of servers) {
      let lost: string[] = []
      // The first page can lose a file itself; the next one then finds everything built.
      for (let attempt = 0; attempt < 3; attempt++) {
        lost = []
        const page = await browser.newPage()
        page.on('requestfailed', request => {
          const why = request.failure()?.errorText ?? ''
          if (request.url().startsWith(server) && /ERR_(CONNECTION|SOCKET)_/.test(why)) lost.push(`${why} ${request.url()}`)
        })
        // Not what it shows: without the tests' stand-ins that may be nothing. Every file it asks for is what counts.
        await page.goto(server, { waitUntil: 'networkidle', timeout: WARMUP_TIMEOUT_MS })
        await page.close()
        if (!lost.length) break
      }
      if (lost.length) throw new Error(`e2e warm-up: ${server} loses files even with one page alone: ${lost.join(', ')}`)
    }
  } finally {
    await browser.close()
  }
}
