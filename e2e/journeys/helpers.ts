/**
 * Helpers shared by the user-journey specs (KAN-9549): small, generic, and built only on the fixtures that
 * already exist (e2e/fixtures.ts, e2e/fakes, e2e/control/printer.ts). Everything is localhost or a made-up
 * test address answered by page.route: no live printer, no production service, no real credential.
 */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { CONSOLE } from '../fakes/console'
import { ready } from '../fixtures'

/** The headers a cross-origin fake needs for the page to read its answer. */
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** Control at `path`, past the splash. */
export async function openPage (page: Page, path = '/') {
  await page.goto(path)
  await ready(page)
}

/** What a made-up printer on this network does when the page asks it. */
export type NearbyKind =
  /** Answers, and lets this browser in: its row says Open. */
  | 'open'
  /** Answers its identity, but its Moonraker wants a sign-in (401): the row says it wants access. */
  | 'locked'

export interface NearbyPrinterSpec {
  /** The EndpointId the console lists it under, and the page's key for it. */
  id: string;
  /** As its screen shows it: "muon-hazel-41c2". */
  name: string;
  /** Its made-up address on this network. */
  host: string;
  kind: NearbyKind;
}

const IDLE = { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } }

/**
 * The console's nearby list and each printer's own answers, for a page signed out or in. Returns what the page asked
 * of each address ("METHOD /path"), so a test can say what was and was not sent.
 */
export async function serveNearby (page: Page, printers: NearbyPrinterSpec[]) {
  const requests: Record<string, string[]> = Object.fromEntries(printers.map(p => [p.host, []]))
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: CORS,
    body: JSON.stringify({ printers: printers.map(p => ({ printer_id: p.id, name: p.name, model: 'M1', linked: false, local_addrs: [p.host] })) })
  }))
  for (const p of printers) {
    await page.route(`http://${p.host}/**`, route => {
      const request = route.request()
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      const url = new URL(request.url())
      requests[p.host].push(`${request.method()} ${url.pathname}`)
      if (url.pathname === '/server/muon/identity') {
        const suffix = p.name.slice(-4)
        return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ name: p.name, display: p.name, endpoint_id: p.id, derived_name: p.name.split('-')[1] ?? p.name, suffix, ...(p.kind === 'open' ? { entry: 'open' } : {}) }) })
      }
      if (p.kind === 'locked') return route.fulfill({ status: 401, contentType: 'application/json', headers: CORS, body: JSON.stringify({ error: { code: 401, message: 'Unauthorized' } }) })
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ result: { status: IDLE } }) })
    })
  }
  return requests
}

/**
 * Control's saved printers for this page: only these addresses (an empty list is a page with no printer of its own).
 * The shared mock is Boxwood; leave it out to see a list without it.
 */
export async function savedPrinters (page: Page, endpoints: string[]) {
  await page.route('**/config.json', async route => {
    // From disk, as the fixture does: a fetch vite resets under load would leave the request unanswered (KAN-7298).
    const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = endpoints
    await route.fulfill({ json: config })
  })
}
