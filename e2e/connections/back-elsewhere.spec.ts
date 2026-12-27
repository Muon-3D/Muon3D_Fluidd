/**
 * KAN-14142: the printer a page has open goes away and comes back at another address. Its old one answers nobody any more, so
 * the page's own reconnecting can't bring it back: it has to be looked for where it is known to be, and opened there.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from '../control/printer'

test.use({ serviceWorkers: 'block' })

const ID = 'mockendpointboxwood367a'
const NAME = 'muon-boxwood-367a.local'
const OPEN = { 'access-control-allow-origin': '*' }
const IDENTITY = { name: 'Boxwood', display: 'Boxwood 367a', endpoint_id: ID, derived_name: 'boxwood', suffix: '367a' }

const state = (page: Page) => page.evaluate(async path => {
  const { default: store } = await import(path)
  return { at: store.state.config.apiUrl as string, open: store.state.socket.open as boolean }
}, ['', 'src', 'store', 'index.ts'].join('/'))

/** The printer goes by its name from `move` on; until then the name says nothing, and after it the old address does not. */
async function movable (page: Page) {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  let where: 'old' | 'away' | 'new' = 'old'
  await page.route(new RegExp(`^http://localhost:${MOCK_PORT}/`), route => {
    if (where !== 'old') return route.abort('connectionrefused')
    return new URL(route.request().url()).pathname === '/server/muon/identity' ? route.fulfill({ json: IDENTITY, headers: OPEN }) : route.fallback()
  })
  await page.route(`http://${NAME}/**`, async route => {
    if (where !== 'new') return route.abort('namenotresolved')
    const url = new URL(route.request().url())
    if (url.pathname === '/server/muon/identity') return route.fulfill({ json: IDENTITY, headers: OPEN })
    const response = await route.fetch({ url: `http://localhost:${MOCK_PORT}${url.pathname}${url.search}` })
    await route.fulfill({ response, headers: { ...response.headers(), ...OPEN } })
  })
  await page.routeWebSocket(new RegExp(`^ws://${NAME.replace(/\./g, '\\.')}/websocket`), socket => {
    if (where !== 'new') return socket.close()
    const there = new WebSocket(`ws://localhost:${MOCK_PORT}/websocket`)
    const waiting: string[] = []
    there.onopen = () => waiting.splice(0).forEach(message => there.send(message))
    there.onmessage = message => socket.send(String(message.data))
    socket.onMessage(message => there.readyState === WebSocket.OPEN ? there.send(String(message)) : waiting.push(String(message)))
    socket.onClose(() => there.close())
  })
  return {
    leave: async () => { where = 'away'; await printer.offline() },
    comeBackElsewhere: () => { where = 'new' }
  }
}

const inFound = (page: Page) => page.evaluate(async path => {
  const { discoveryState } = await import(path)
  return discoveryState.found.map((p: { endpointId: string }) => p.endpointId) as string[]
}, ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))

test('KAN-14142: a printer that comes back at another address is found by its name and opened there', async ({ page }) => {
  // The page looks for it every 30 s, on the clock of the browser: a clock set forward runs ahead of the answers.
  test.setTimeout(150_000)
  const printer = await movable(page)
  await page.goto('/')
  await ready(page)
  await expect.poll(() => inFound(page), { timeout: 30_000 }).toContain(ID)
  expect(await state(page)).toEqual({ at: `http://localhost:${MOCK_PORT}`, open: true })
  await printer.leave()
  await expect.poll(() => inFound(page), { timeout: 30_000 }).not.toContain(ID)
  printer.comeBackElsewhere()
  await expect.poll(() => state(page), { timeout: 60_000 }).toEqual({ at: `http://${NAME}`, open: true })
})
