import type { Page } from '@playwright/test'
import type { PrinterHandle } from './printer'

/** Answer the press-time HTTP reads from the same per-page printer as the live socket. */
export async function usePartsReads (page: Page, printer: PrinterHandle) {
  const reads = { count: 0, fail: false }
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': '*'
  }
  await page.route(url => url.pathname.endsWith('/printer/objects/query') &&
    url.searchParams.has('print_stats') && !!url.searchParams.get('m1_machine')?.split(',').includes('missing'), route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    reads.count++
    if (reads.fail) return route.fulfill({ status: 503, headers, json: {} })
    return route.fulfill({ headers, json: { result: { status: printer.state.status } } })
  })
  await page.route(url => url.pathname.endsWith('/server/job_queue/status'), route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    return route.fulfill({ headers, json: { result: { queued_jobs: [], queue_state: 'ready' } } })
  })
  return reads
}
