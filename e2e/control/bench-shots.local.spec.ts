import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'

const OUT = 'C:/Users/jack/OneDrive/Desktop/Coding/Muon/align-control-shots/bench'
const FOUND_HOST = '192.168.77.6'
const now = () => Math.floor(Date.now() / 1000)
const cp = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: now(), online: true, online_since: 1_700_000_000, role: 'operator', ...extra })

const PRINTERS = [
  cp('p-elm', 'Elm'), cp('p-cedar', 'Cedar'), cp('p-ash', 'Ash'),
  cp('p-birch', 'Birch'), cp('p-maple', 'Maple'), cp('p-pine', 'Pine', { online: false, last_seen: now() - 86_400 }),
  cp('p-elder', 'Elder', { shared: true, sharer: { account_id: 'a-mara', display_name: 'Mara' } })
]
const GROUPS = [
  { id: 'g1', name: 'Workshop bench', printers: ['p-elm', 'p-cedar', 'p-ash'] },
  { id: 'g2', name: 'Office', printers: ['p-birch', 'p-maple', 'p-pine'] }
]

async function route (page: Page) {
  await page.route(`${CONSOLE}/v1/printers`, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ printers: PRINTERS }) }))
  await page.route(`${CONSOLE}/v1/fleet/layout`, async r => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': '*' }
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers })
    return r.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ layout: { groups: GROUPS } }) })
  })
  await page.route(`${CONSOLE}/v1/links/nearby`, r => r.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ printers: [{ printer_id: 'larch-41c2', name: 'muon-larch-41c2', model: 'M1', linked: false, local_addrs: [FOUND_HOST] }] })
  }))
  await page.route(`http://${FOUND_HOST}/**`, r => {
    const url = new URL(r.request().url())
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers })
    if (url.pathname === '/server/muon/identity') return r.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ name: 'muon-larch-41c2', display: 'muon-larch-41c2', endpoint_id: 'larch-41c2', derived_name: 'larch', suffix: '41c2' }) })
    return r.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } } } }) })
  })
}

/** Live state is read over Iroh, which a test has none of: write it into the page's own stores, and keep writing. */
async function injectStates (page: Page) {
  await page.evaluate(async () => {
    const st = await import(/* @vite-ignore */ '/src/services/muon-cloud/state.ts')
    const lf = await import(/* @vite-ignore */ '/src/services/foreign-printers/live.ts')
    const Vue = (await import(/* @vite-ignore */ '/node_modules/.vite/deps/vue.js').catch(() => import(/* @vite-ignore */ 'vue'))).default
    const t = Date.now()
    const mats: Record<string, any> = {
      'p-elm': { name: 'PLA', colour: '#e8603c' }, 'p-cedar': { name: 'PETG', colour: '#3c8be8' }, 'p-ash': { name: 'PLA', colour: '#4fbf7a' },
      'p-birch': { name: 'ABS', colour: '#e8c93c' }, 'p-maple': { name: 'PLA', colour: '#a05be8' }, 'p-elder': { name: 'PETG', colour: '#dde3e3' }
    }
    const s = (state: string, progress: number, file: string | undefined, ex: number, exT: number, bed: number, bedT: number, layer?: number) =>
      ({ reachable: true, state, progress, filename: file, extruder: { temperature: ex, target: exT }, bed: { temperature: bed, target: bedT }, layer, totalLayers: layer ? 240 : undefined, printDuration: 3000, totalDuration: 5200, updatedAt: t })
    const status: Record<string, any> = {
      'p-elm': s('printing', 0.62, 'bracket_v3.gcode', 215, 215, 60, 60, 148),
      'p-cedar': s('printing', 0.04, 'gear_housing.gcode', 180, 220, 41, 60, 2),
      'p-ash': s('standby', 0, undefined, 24, 0, 23, 0),
      'p-birch': s('paused', 0.35, 'lid.gcode', 214, 215, 59, 60, 80),
      'p-maple': s('printing', 0.91, 'phone_stand.gcode', 215, 215, 60, 60, 220),
      'p-elder': s('printing', 0.48, 'vase.gcode', 230, 230, 70, 70, 99)
    }
    const apply = () => {
      for (const [id, v] of Object.entries(status)) (Vue as any).set(st.cloudState.status, id, { ...v, material: mats[id], updatedAt: Date.now() })
      const recs = lf.liveForeign.records
      if (!recs.find((r: any) => r.id === 'shot-voron')) {
        recs.push({ id: 'shot-voron', kind: 'moonraker', name: 'Workshop Voron', model: 'Voron 2.4', host: '192.168.1.25', via: 'direct', formFactor: 'open-frame', credentialsRef: null, addedAt: 0 })
      }
      ;(Vue as any).set(lf.liveForeign.status, 'shot-voron', { state: 'printing', message: 'Printing', file: 'bracket.gcode', progress: 0.55, timeLeft: 1800, temps: [{ id: 'nozzle', actual: 214, target: 215 }, { id: 'bed', actual: 59, target: 60 }], cameraUrl: null })
    }
    apply()
    ;(window as any).__shotTimer = setInterval(apply, 300)
  })
}

async function setTheme (page: Page, mode: 'Dark' | 'Light') {
  await page.goto('/boxwood-367a/settings#general')
  await ready(page)
  await page.getByTestId('setting-theme-mode').getByRole('radio', { name: mode }).click()
  await page.waitForTimeout(600)
}

test.describe('signed in shots', () => {
  test.use({ signedIn: true })
  for (const mode of ['Dark', 'Light'] as const) {
    test(`all printers ${mode}`, async ({ page, isMobile }, info) => {
      test.setTimeout(240_000)
      const size = info.project.name === 'phone' ? 'phone' : 'desktop'
      await route(page)
      await setTheme(page, mode)
      await page.goto('/')
      await ready(page)
      await injectStates(page)
      for (const view of ['bench', 'grid', 'list']) {
        await page.getByTestId(`view-${view}`).click()
        await expect(page.getByTestId(`view-${view}`)).toHaveAttribute('aria-pressed', 'true')
        await page.waitForTimeout(2500)
        await page.screenshot({ path: `${OUT}/signed-${view}-${size}-${mode.toLowerCase()}.png` })
        if (view === 'bench' && size === 'desktop') await page.screenshot({ path: `${OUT}/signed-bench-full-desktop-${mode.toLowerCase()}.png`, fullPage: true })
      }
      await page.evaluate(() => clearInterval((window as any).__shotTimer))
      if (mode === 'Light') await setTheme(page, 'Dark')
    })
  }
})
