import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { PAUSE_REFUSED, PRINTER, useGatePrinter } from '../fakes/gatePrinter'

// KAN-9775 (KAN-9771 phase 1): Control sends the printer session on HTTP and a one-shot ticket on the socket.
test.use({ serviceWorkers: 'block' })

let role = 'viewer'
const PRINTER_ID = 'mockendpointboxwood367a'
/** The account service's nearby record: what binds this address to the printer id (never what the printer says of itself). */
async function nearby (page: Page) {
  await page.route(`${CONSOLE}/v1/links/nearby*`, route => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    return route.fulfill({
      json: { printers: [{ printer_id: PRINTER_ID, name: 'Boxwood', model: 'M1', linked: true, local_addrs: ['localhost'] }] },
      headers: { 'access-control-allow-origin': '*' }
    })
  })
}
async function claims (page: Page) {
  await nearby(page)
  await page.route(`${CONSOLE}/v1/printers/*/lan-claim`, route => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    return route.fulfill({ json: { claim: `claim:${role}`, version: 2, role }, headers: { 'access-control-allow-origin': '*' } })
  })
}

const pauseOverHttp = (page: Page) => page.evaluate(async url => {
  const m = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
  const r = await m.lanFetch(`${url}/printer/print/pause`, { method: 'POST' })
  return { status: r.status, text: await r.text() }
}, PRINTER)

/** Control's socket API is fire and forget: what the printer decided is read from the fake printer. */
const pauseOverSocket = (page: Page) => page.evaluate(() => {
  (document.querySelector('#app') as any).__vue__.$socket.emit('printer.print.pause')
})

async function connected (page: Page, open: (p: string) => Promise<void>, gate: { upgrades: string[] }) {
  await open('/control')
  await expect.poll(() => gate.upgrades.length, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect.poll(() => page.evaluate(() => (document.querySelector('#app') as any).__vue__.$store.state.socket.open), { timeout: 30_000 }).toBe(true)
}

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test('a viewer\'s pause is refused over HTTP and over the WebSocket; the socket opens by ticket, not session', async ({ page, open }) => {
    role = 'viewer'
    await claims(page)
    const gate = await useGatePrinter(page, 'gate', { open: true })
    await connected(page, open, gate)
    expect(await pauseOverHttp(page)).toEqual({ status: 403, text: PAUSE_REFUSED })
    await pauseOverSocket(page)
    await expect.poll(() => gate.refusedWs).toBe(1)
    expect(gate.paused).toEqual({ http: 0, ws: 0 })
    // The socket URL carries a ticket only: never the session.
    expect(gate.upgrades.at(-1)).toMatch(/muon_ticket=t\d+/)
    for (const u of gate.upgrades) expect(u).not.toMatch(/muon_session|s\d+-viewer/)
    expect(gate.seen.every(s => !s.hasSessionParam)).toBe(true)
    // The header reached the printer on a cross-origin call (Playwright hides the preflight; the fake answers one as the gate does).
    expect(gate.seen.some(s => s.path === '/printer/print/pause' && s.session?.endsWith('-viewer'))).toBe(true)
  })

  test('an operator\'s pause is allowed over HTTP and over the WebSocket', async ({ page, open }) => {
    role = 'operator'
    await claims(page)
    const gate = await useGatePrinter(page, 'gate', { open: true })
    await connected(page, open, gate)
    expect((await pauseOverHttp(page)).status).toBe(200)
    await pauseOverSocket(page)
    await expect.poll(() => gate.paused).toEqual({ http: 1, ws: 1 })
    expect(gate.refusedWs).toBe(0)
  })

  test('a reconnect asks for a fresh ticket', async ({ page, open }) => {
    role = 'operator'
    await claims(page)
    const gate = await useGatePrinter(page, 'gate', { open: true })
    await connected(page, open, gate)
    const first = gate.upgrades.length
    await page.evaluate(() => (document.querySelector('#app') as any).__vue__.$socket.connection?.close?.())
    await expect.poll(() => gate.upgrades.length, { timeout: 45_000 }).toBeGreaterThan(first)
    const tickets = gate.upgrades.map(u => new URL(u).searchParams.get('muon_ticket'))
    expect(new Set(tickets).size).toBe(tickets.length)
    expect(tickets.every(Boolean)).toBe(true)
  })

  test('the gate closing the socket with 1008 (session ran out) reconnects at once with a fresh ticket', async ({ page, open }) => {
    role = 'operator'
    await claims(page)
    const gate = await useGatePrinter(page, 'gate', { open: true })
    await connected(page, open, gate)
    const before = gate.upgrades.length
    await gate.closeSockets(1008, 'session_expired')
    await expect.poll(() => gate.upgrades.length, { timeout: 15_000 }).toBeGreaterThan(before)
    await expect.poll(() => page.evaluate(() => (document.querySelector('#app') as any).__vue__.$store.state.socket.open), { timeout: 30_000 }).toBe(true)
    const tickets = gate.upgrades.map(u => new URL(u).searchParams.get('muon_ticket'))
    expect(new Set(tickets).size).toBe(tickets.length)
    await pauseOverSocket(page)
    await expect.poll(() => gate.paused.ws).toBe(1)
  })

  test('an old printer (probe answers HTML) gets neither a header nor a ticket, and works as today', async ({ page, open }) => {
    role = 'operator'
    await claims(page)
    const gate = await useGatePrinter(page, 'old')
    await connected(page, open, gate)
    expect((await pauseOverHttp(page)).status).not.toBe(403)
    expect(gate.seen.filter(s => s.session)).toEqual([])
    expect(gate.seen.filter(s => s.hasSessionParam || s.ticket)).toEqual([])
    expect(gate.seen.filter(s => s.path.endsWith('/ws-ticket'))).toEqual([])
    expect(gate.upgrades.every(u => !/muon_/.test(u))).toBe(true)
  })
})

test.describe('signed out', () => {
  test('an open printer with no account still works as an open guest', async ({ page, open }) => {
    await claims(page)
    const gate = await useGatePrinter(page, 'gate', { open: true })
    await connected(page, open, gate)
    expect(gate.seen.filter(s => s.session)).toEqual([])
    expect((await pauseOverHttp(page)).status).toBe(200)
    await pauseOverSocket(page)
    await expect.poll(() => gate.paused.ws).toBe(1)
    expect(gate.upgrades.at(-1)).toMatch(/muon_ticket=/)
  })

  test('an old printer with no account is untouched', async ({ page, open }) => {
    await nearby(page)
    const gate = await useGatePrinter(page, 'old')
    await connected(page, open, gate)
    expect(gate.seen.filter(s => s.session || s.hasSessionParam || s.ticket)).toEqual([])
  })
})
