import { expect, type Page } from '@playwright/test'
import { ready } from '../fixtures'
import { cardsStill } from './cards-still'
import { PRESETS, usePrinter } from './printer'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** Three open printers on this network, each at an address of its own. */
export const NEARBY = [
  { name: 'Ash M1', id: 'a1'.repeat(32), at: '192.168.1.11' },
  { name: 'Birch M1', id: 'b2'.repeat(32), at: '192.168.1.12' },
  { name: 'Cedar M1', id: 'c3'.repeat(32), at: '192.168.1.13' }
]

/**
 * The printers page with those three on it. Each says who it is at its address and takes a stop there, so where a stop
 * went is read from the printers themselves: nothing else on the page ever posts one. `sent` has the addresses, one for
 * each stop that arrived.
 */
export async function threeNearby (page: Page, view: string, nearby = NEARBY) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  const sent: string[] = []
  await page.route('**/v1/links/nearby', route => route.fulfill({
    headers: CORS,
    json: { printers: nearby.map(p => ({ printer_id: p.id, name: p.name, model: 'M1', linked: false, access: 'open', local_addrs: [p.at] })) }
  }))
  for (const p of nearby) {
    await page.route(`http://${p.at}/**`, route => {
      const path = new URL(route.request().url()).pathname
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      if (path === '/server/muon/identity') return route.fulfill({ json: { endpoint_id: p.id, name: p.name, display: p.name }, headers: CORS })
      if (path !== '/printer/emergency_stop') return route.abort()
      sent.push(p.at)
      return route.fulfill({ json: { result: 'ok' }, headers: CORS })
    })
  }
  // Firefox counts the HomeCard import in 'load'. places-still holds it until the simple menu opens (KAN-14111).
  const heldCards = view === 'cards' && page.context().browser()?.browserType().name() === 'firefox'
  await page.goto(`/?view=${view}`, { waitUntil: heldCards ? 'domcontentloaded' : 'load' })
  await ready(page)
  for (const p of nearby) await expect(page.getByRole('button', { name: new RegExp(`^(More actions for|Options for) ${p.name}$`) }).first()).toBeAttached()
  await expect(page.getByText(/Looking for it on this network/)).toHaveCount(0)
  await cardsStill(page)
  return { printer, sent }
}
