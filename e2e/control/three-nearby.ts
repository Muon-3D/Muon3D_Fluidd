import { expect, type Page } from '@playwright/test'
import { ready } from '../fixtures'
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
export async function threeNearby (page: Page, view: string) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  const sent: string[] = []
  await page.route('**/v1/links/nearby', route => route.fulfill({
    headers: CORS,
    json: { printers: NEARBY.map(p => ({ printer_id: p.id, name: p.name, model: 'M1', linked: false, access: 'open', local_addrs: [p.at] })) }
  }))
  for (const p of NEARBY) {
    await page.route(`http://${p.at}/**`, route => {
      const path = new URL(route.request().url()).pathname
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      if (path === '/server/muon/identity') return route.fulfill({ json: { endpoint_id: p.id, name: p.name, display: p.name }, headers: CORS })
      if (path !== '/printer/emergency_stop') return route.abort()
      sent.push(p.at)
      return route.fulfill({ json: { result: 'ok' }, headers: CORS })
    })
  }
  await page.goto(`/?view=${view}`)
  await ready(page)
  for (const p of NEARBY) await expect(page.getByRole('button', { name: new RegExp(`^(More actions for|Options for) ${p.name}$`) }).first()).toBeAttached()
  await expect(page.getByText(/Looking for it on this network/)).toHaveCount(0)
  // A printer listed by the service is drawn anew as it answers at its address (KAN-13615): the cards are taken after that.
  const still = () => page.evaluate(async () => {
    const cards = () => [...document.querySelectorAll('.printer-more')]
    const before = cards()
    await new Promise(resolve => setTimeout(resolve, 1500))
    const after = cards()
    return before.length === after.length && before.every((el, i) => el === after[i])
  })
  await expect.poll(still, { message: 'the cards stand still', timeout: 30_000 }).toBe(true)
  return { printer, sent }
}
