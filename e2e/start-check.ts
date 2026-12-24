import type { Page } from '@playwright/test'

/**
 * Control reads the printer afresh right before it starts a print (KAN-13311),
 * over HTTP, and the shared mock Moonraker is always mid-print there. A test
 * that starts a print answers that one read as an idle printer; every other
 * query goes on as before.
 */
export async function answerStartCheck (page: Page) {
  await page.route(
    url => url.pathname.endsWith('/printer/objects/query') && decodeURIComponent(url.search).includes('print_stats=state,filename&pause_resume=is_paused'),
    route => {
      if (route.request().method() !== 'GET') return route.fallback()
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ result: { status: { print_stats: { state: 'standby', filename: '' }, pause_resume: { is_paused: false } } } })
      })
    }
  )
}
