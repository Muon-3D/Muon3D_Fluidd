/**
 * KAN-6404 / KAN-6776: joining a network from Control's Wi-Fi page.
 *
 * - The password dialog shows words, not locale keys. An empty password is sent as none, and a key
 *   no WPA network takes is refused before it is sent.
 * - A scan the printer refuses with 409 (busy) is asked again, with no error shown.
 * - An older image without /wifi/show (by its own openapi.json) still lists its networks.
 * - A join whose answer never comes is checked with GET /wifi/current: joined, not joined (only after the
 *   printer's join deadline), or contact lost with steps. MuonOS's "restored" answer is a failed join.
 *
 * Each test changes the Aux API with page.route only; the shared mock stays as it is.
 */
import { test, expect } from '../fixtures'
import { checkPhoneField } from './wifi-field'
import { usePrinter } from './printer'

type Page = import('@playwright/test').Page
type Json = Record<string, unknown>

const AUX = '**/server/aux'
const OFFICE = { in_use: true, ssid: 'Office', bssid: 'AA:BB:CC:00:00:03', mode: 'Infra', chan: 11, freq: 2462, rate: 130, signal: 41, security: 'WPA2 WPA3' }
const WORKSHOP = { ...OFFICE, ssid: 'Workshop', bssid: 'AA:BB:CC:00:00:01' }

/** Nothing saved, so Office asks for a password. */
async function nothingSaved (page: Page) {
  await page.route(`${AUX}/wifi/saved**`, route => route.fulfill({ json: [] }))
}

async function openJoinDialog (page: Page) {
  await page.getByTestId('wifi-networks').locator('[data-ssid="Office"]').getByRole('button', { name: 'Connect' }).click()
  await page.getByTestId('wifi-proceed').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Wi-Fi key for Office' })).toBeVisible()
  return dialog
}

/** GET /wifi/current answers from `answer`, which returns a network, null, or 'drop'. */
async function routeCurrent (page: Page, answer: (n: number) => Json | null | 'drop') {
  const hits = { n: 0 }
  await page.route(`${AUX}/wifi/current**`, route => {
    // The rail's own light poll (KAN-9221) asks with update=false; only the join's probes are counted and scripted here.
    if (new URL(route.request().url()).searchParams.has('update')) return route.fulfill({ json: WORKSHOP })
    const a = answer(hits.n++)
    return a === 'drop' ? route.abort('failed') : route.fulfill({ json: a })
  })
  return hits
}

/**
 * Steps the fake clock 3 s at a time until `done` shows, each step waiting for the check it starts.
 * The page clock also runs on its own, so the step count that reaches the deadline varies.
 */
async function checksUntil (page: Page, hits: { n: number }, done: import('@playwright/test').Locator, maxSteps = 35) {
  for (let i = 0; i < maxSteps && !(await done.isVisible()); i++) {
    const before = hits.n
    await page.clock.runFor(3000)
    await expect.poll(async () => hits.n > before || await done.isVisible()).toBe(true)
  }
  await expect(done).toBeVisible()
}

/** Each check waits 3 s on the fake clock, then asks the printer. */
async function checks (page: Page, hits: { n: number }, count: number) {
  for (let i = 0; i < count; i++) {
    const before = hits.n
    await page.clock.runFor(3000)
    await expect.poll(() => hits.n).toBeGreaterThan(before)
  }
}

/** Joins Office with a password, the join's own answer dropping. */
async function joinDropped (page: Page) {
  await page.route(`${AUX}/wifi/connect`, route => route.abort('failed'))
  const dialog = await openJoinDialog(page)
  await dialog.getByTestId('wifi-key').fill('correct horse')
  await dialog.getByTestId('wifi-connect').click()
  await expect(page.getByTestId('wifi-join-check')).toHaveAttribute('data-phase', 'checking')
  await expect(page.getByTestId('wifi-join-check-text')).toHaveText('No answer from the printer while it joins Office. Asking it again for up to a minute.')
}

test.describe('joining a network (KAN-6404, KAN-6776)', () => {
  test('the settings dialog gives the Wi-Fi key a full row', async ({ page, open }) => {
    await usePrinter(page)
    await nothingSaved(page)
    await open('/wifi')
    const dialog = await openJoinDialog(page)
    await checkPhoneField(page, dialog.getByTestId('wifi-key'), dialog.getByTestId('wifi-connect'))
  })

  test('the dialog has real words, refuses a bad key before sending, and sends an empty one as none', async ({ page, open }) => {
    await usePrinter(page)
    await nothingSaved(page)
    const posts: Json[] = []
    await page.route(`${AUX}/wifi/connect`, route => {
      posts.push(route.request().postDataJSON())
      return route.fulfill({ json: { status: 'connecting', ssid: 'Office', replaced: false } })
    })
    await open('/wifi')
    const dialog = await openJoinDialog(page)
    await expect(dialog.getByTestId('wifi-connect')).toHaveText('Connect')
    await expect(dialog.getByTestId('wifi-password-hint')).toHaveText('Leave it empty if the printer has already saved this network.')
    await expect(page.getByText('app.general', { exact: false })).toHaveCount(0)
    await expect(page.getByText('app.wifi', { exact: false })).toHaveCount(0)

    await dialog.getByTestId('wifi-key').fill('short')
    await dialog.getByTestId('wifi-connect').click()
    await expect(dialog.getByText('A Wi-Fi password is 8 to 63 characters, or 64 hexadecimal digits.')).toBeVisible()
    expect(posts).toEqual([])

    await dialog.getByTestId('wifi-key').fill('')
    await dialog.getByTestId('wifi-connect').click()
    await expect(page.getByText('Sucessfully Connected to Office')).toBeVisible()
    expect(posts).toEqual([{ ssid: 'Office' }])
  })

  test('a scan answered 409 (busy) is asked again, and the list shows with no error', async ({ page, open }) => {
    await usePrinter(page)
    const scans = { n: 0 }
    await page.route(`${AUX}/wifi/scan**`, route => {
      if (scans.n++ < 2) return route.fulfill({ status: 409, json: { detail: 'at most 4 Wi-Fi operations may be in flight at once' } })
      return route.fallback()
    })
    await open('/wifi')
    await expect(page.getByTestId('wifi-networks').locator('[data-ssid="Office"]')).toBeVisible({ timeout: 15_000 })
    expect(scans.n).toBeGreaterThanOrEqual(3)
    await expect(page.getByTestId('wifi-route-problem')).toHaveCount(0)
    await expect(page.getByTestId('flash-message')).toHaveCount(0)
  })

  test('an older image with neither /wifi/saved nor /wifi/show lists its networks and asks for passwords', async ({ page, open }) => {
    await usePrinter(page)
    const shows = { n: 0 }
    await page.route(`${AUX}/wifi/saved**`, route => route.fulfill({ status: 404, json: { detail: 'Not Found' } }))
    await page.route(`${AUX}/wifi/show**`, route => { shows.n++; return route.fulfill({ status: 404, json: { detail: 'Not Found' } }) })
    // The mock's openapi.json lists no paths: the printer itself has no /wifi/show.
    await open('/wifi')
    await expect(page.getByTestId('wifi-networks').locator('[data-ssid="Office"]')).toBeVisible()
    await expect(page.getByTestId('wifi-connected')).toContainText('Workshop')
    await openJoinDialog(page)
    expect(shows.n).toBe(1)
    await expect(page.getByTestId('flash-message')).toHaveCount(0)
  })

  test('Connect during a scan: the join waits for it, a 409 is waited out, and it joins with no raw text (KAN-7498)', async ({ page, open }) => {
    await usePrinter(page)
    await nothingSaved(page)
    const hold = { on: false, held: [] as Array<() => void> }
    await page.route(`${AUX}/wifi/scan**`, async route => {
      if (hold.on) await new Promise<void>(resolve => hold.held.push(resolve))
      return route.fallback()
    })
    const connects: Json[] = []
    await page.route(`${AUX}/wifi/connect`, route => {
      connects.push(route.request().postDataJSON())
      if (connects.length === 1) return route.fulfill({ status: 409, json: { detail: 'at most 4 Wi-Fi operations may be in flight at once' } })
      return route.fulfill({ json: { status: 'connecting', ssid: 'Office', replaced: false } })
    })
    await open('/wifi')
    const dialog = await openJoinDialog(page)
    await dialog.getByTestId('wifi-key').fill('correct horse')

    hold.on = true
    await expect.poll(() => hold.held.length, { timeout: 15_000 }).toBeGreaterThan(0) // a poll's scan is in flight
    await dialog.getByTestId('wifi-connect').click()
    await page.waitForTimeout(1500)
    expect(connects).toEqual([]) // queued behind the scan

    hold.on = false
    hold.held.splice(0).forEach(release => release())
    await expect(page.getByText('Sucessfully Connected to Office')).toBeVisible({ timeout: 10_000 })
    expect(connects).toEqual([{ ssid: 'Office', password: 'correct horse' }, { ssid: 'Office', password: 'correct horse' }])
    await expect(page.getByText('in flight', { exact: false })).toHaveCount(0)
    await expect(page.getByText('Error when connecting', { exact: false })).toHaveCount(0)
  })

  test.describe('a join whose answer never comes', () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.install()
      await usePrinter(page)
      await nothingSaved(page)
    })

    test('joined: the printer answers on the new network', async ({ page, open }) => {
      const hits = await routeCurrent(page, n => n === 0 ? 'drop' : OFFICE)
      await open('/wifi')
      await joinDropped(page)
      await checks(page, hits, 2)
      await expect(page.getByText('Sucessfully Connected to Office')).toBeVisible()
      await expect(page.getByTestId('wifi-join-check')).toHaveCount(0)
      await expect(page.getByText('Error when connecting', { exact: false })).toHaveCount(0)
    })

    test('not joined: only once the printer answers on the old network after its join deadline', async ({ page, open }) => {
      const hits = await routeCurrent(page, () => WORKSHOP)
      await open('/wifi')
      await joinDropped(page)
      await checks(page, hits, 10) // 30 s: WPA and DHCP can take this long
      await expect(page.getByTestId('wifi-join-check')).toHaveAttribute('data-phase', 'checking')
      await expect(page.getByText('did not join', { exact: false })).toHaveCount(0)
      await checksUntil(page, hits, page.getByText('The printer did not join Office. It is on Workshop.')) // past 75 s
      await expect(page.getByTestId('wifi-join-check')).toHaveCount(0)
    })

    test('out of reach: says contact was lost, where it goes back to, and how to reconnect', async ({ page, open }) => {
      const hits = await routeCurrent(page, () => 'drop')
      await open('/wifi')
      // The list is there before the printer goes out of reach.
      await expect(page.getByTestId('wifi-networks').locator('[data-ssid="Office"]')).toBeVisible()
      await page.route(`${AUX}/wifi/scan**`, route => route.abort('failed'))
      await joinDropped(page)
      await checksUntil(page, hits, page.locator('[data-tid=wifi-join-check][data-phase=lost]'))
      await expect(page.getByTestId('wifi-join-check-text')).toHaveText("Lost contact with the printer while it joins Office. If it can't join, it goes back to Workshop.")
      await expect(page.getByTestId('wifi-join-steps').locator('li')).toHaveText([
        'Put this device on Office, then reload this page.',
        'If the join failed, put this device back on Workshop, then reload this page.',
        "Or connect over Bluetooth, or on the printer's hotspot if it is on."
      ])
      await expect(page.getByText('Error when connecting', { exact: false })).toHaveCount(0)
      await expect(page.getByText('did not join', { exact: false })).toHaveCount(0)
    })
  })

  test('restored: the printer said it went back, so the join failed', async ({ page, open }) => {
    await usePrinter(page)
    await nothingSaved(page)
    await page.route(`${AUX}/wifi/connect`, route => route.fulfill({
      json: { status: 'restored', ssid: 'Workshop', replaced: false, code: 'wrong_password', restored: true, warning: "Could not connect to 'Office' (Secrets were required), re-connected to 'Workshop'." }
    }))
    await open('/wifi')
    const dialog = await openJoinDialog(page)
    await dialog.getByTestId('wifi-key').fill('wrong horse')
    await dialog.getByTestId('wifi-connect').click()
    await expect(page.getByText('Could not join Office. The printer went back to Workshop.')).toBeVisible()
    await expect(page.getByText('Sucessfully Connected', { exact: false })).toHaveCount(0)
  })
  test('a cancelled secured join leaves no password for the next open-network join', async ({ page, open }) => {
    await usePrinter(page)
    await nothingSaved(page)
    const CAFE = { ...OFFICE, in_use: false, ssid: 'Cafe', bssid: 'AA:BB:CC:00:00:09', security: '' }
    await page.route(`${AUX}/wifi/scan**`, route => route.fulfill({ json: [WORKSHOP, { ...OFFICE, in_use: false }, CAFE] }))
    const posts: Json[] = []
    await page.route(`${AUX}/wifi/connect`, route => {
      posts.push(route.request().postDataJSON())
      return route.fulfill({ json: { status: 'connecting', ssid: 'Cafe', replaced: false } })
    })
    await open('/wifi')
    const dialog = await openJoinDialog(page)
    await dialog.getByTestId('wifi-key').fill('correct horse')
    await dialog.getByTestId('wifi-password-cancel').click()
    await expect(page.getByRole('heading', { name: 'Wi-Fi key for Office' })).toBeHidden()

    await page.getByTestId('wifi-networks').locator('[data-ssid="Cafe"]').getByRole('button', { name: 'Connect' }).click()
    await page.getByTestId('wifi-proceed').click()
    await expect(page.getByText('Sucessfully Connected to Cafe')).toBeVisible()
    expect(posts).toEqual([{ ssid: 'Cafe' }])

    // And the dialog reopened for the secured network starts empty.
    const again = await openJoinDialog(page)
    await expect(again.getByTestId('wifi-key')).toHaveValue('')
  })

  test('a join POST still in flight when the card is closed answers later: no toast, no more polling', async ({ page, open }) => {
    await page.clock.install()
    await usePrinter(page)
    await nothingSaved(page)
    const hits = await routeCurrent(page, () => OFFICE)
    const held: Array<() => void> = []
    let posted = 0
    await page.route(`${AUX}/wifi/connect`, async route => {
      posted++
      await new Promise<void>(resolve => held.push(resolve))
      return route.fulfill({ json: { status: 'connecting', ssid: 'Office', replaced: false } }).catch(() => {})
    })
    await open('/wifi')
    const dialog = await openJoinDialog(page)
    await dialog.getByTestId('wifi-key').fill('correct horse')
    await dialog.getByTestId('wifi-connect').click()
    await expect.poll(() => posted).toBe(1)

    // Close the card: move to another page inside the app, without a reload.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page.getByTestId('wifi-networks')).toHaveCount(0)
    const before = hits.n
    held.splice(0).forEach(release => release())
    await page.clock.runFor(30_000)
    await page.waitForTimeout(500)
    await expect(page.getByText('Sucessfully Connected', { exact: false })).toHaveCount(0)
    expect(hits.n).toBe(before)
  })

  test('a join behind a 409 whose answer drops, with a probe nobody answers, leaves "checking" within its deadline', async ({ page, open }) => {
    await page.clock.install()
    await usePrinter(page)
    await nothingSaved(page)
    await page.route(`${AUX}/wifi/current**`, () => new Promise<void>(() => {})) // never answers
    let posts = 0
    await page.route(`${AUX}/wifi/connect`, route => {
      posts++
      if (posts === 1) return route.fulfill({ status: 409, json: { detail: 'at most 4 Wi-Fi operations may be in flight at once' } })
      return route.abort('failed')
    })
    await open('/wifi')
    const dialog = await openJoinDialog(page)
    // A successful rescan immediately clears the lost state. Keep the printer
    // out of reach after the dropped POST, as in the lost-contact case above.
    await page.route(`${AUX}/wifi/scan**`, route => route.abort('failed'))
    await dialog.getByTestId('wifi-key').fill('correct horse')
    await dialog.getByTestId('wifi-connect').click()
    await expect(page.getByTestId('wifi-join-check')).toHaveAttribute('data-phase', 'checking')
    for (let i = 0; i < 40 && (await page.getByTestId('wifi-join-check').getAttribute('data-phase')) === 'checking'; i++) {
      await page.clock.runFor(5000)
      await page.waitForTimeout(150)
    }
    await expect(page.getByTestId('wifi-join-check')).toHaveAttribute('data-phase', 'lost')
    expect(posts).toBe(2)
  })

  test('a scan entry with blank security is an open network: it joins with no password dialog (the real API shape)', async ({ page, open }) => {
    // Terse nmcli prints an empty SECURITY for an open network, so blank means open. Do not "fix" this.
    await usePrinter(page)
    await nothingSaved(page)
    const GUEST = { ...OFFICE, in_use: false, ssid: 'Guest', bssid: 'AA:BB:CC:00:00:0A', security: '' }
    await page.route(`${AUX}/wifi/scan**`, route => route.fulfill({ json: [WORKSHOP, GUEST] }))
    const posts: Json[] = []
    await page.route(`${AUX}/wifi/connect`, route => {
      posts.push(route.request().postDataJSON())
      return route.fulfill({ json: { status: 'connecting', ssid: 'Guest', replaced: false } })
    })
    await open('/wifi')
    await page.getByTestId('wifi-networks').locator('[data-ssid="Guest"]').getByRole('button', { name: 'Connect' }).click()
    await page.getByTestId('wifi-proceed').click()
    await expect(page.getByText('Sucessfully Connected to Guest')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Wi-Fi key for Guest' })).toHaveCount(0)
    expect(posts).toEqual([{ ssid: 'Guest' }])
  })

  test.describe('the printer changes while a join is in flight', () => {
    const OTHER = 'http://printer-b.test:7125'

    /** A client-side change of printer: the card stays open and talks to another address. */
    async function switchPrinter (page: Page) {
      await page.evaluate(async base => {
        const m = await import(/* @vite-ignore */ ['', 'src', 'aux_api', 'useAuxApi.ts'].join('/'))
        m.setAuxApiBasePath(base)
      }, OTHER)
    }

    /** A join POST to the first printer that is not answered until `release()`. */
    async function holdJoin (page: Page) {
      const held: Array<() => void> = []
      let posted = 0
      await page.route(`${AUX}/wifi/connect`, async route => {
        if (route.request().url().startsWith(OTHER)) return route.fulfill({ json: { status: 'connecting', ssid: 'Office', replaced: false } })
        posted++
        await new Promise<void>(resolve => held.push(resolve))
        return route.fulfill({ json: { status: 'connecting', ssid: 'Office', replaced: false } }).catch(() => {})
      })
      return { posted: () => posted, release: () => held.splice(0).forEach(r => r()) }
    }

    test.beforeEach(async ({ page }) => {
      await page.clock.install()
      await usePrinter(page)
      await nothingSaved(page)
      await routeCurrent(page, () => OFFICE)
    })

    test('the card leaves "joining" and scans the new printer (KAN-7726)', async ({ page, open }) => {
      const join = await holdJoin(page)
      const otherScans: string[] = []
      page.on('request', r => { if (r.url().startsWith(`${OTHER}/server/aux/wifi/scan`)) otherScans.push(r.url()) })
      await open('/wifi')
      const dialog = await openJoinDialog(page)
      await dialog.getByTestId('wifi-key').fill('correct horse')
      await dialog.getByTestId('wifi-connect').click()
      await expect.poll(() => join.posted()).toBe(1)

      await switchPrinter(page)
      await expect.poll(() => otherScans.length).toBeGreaterThan(0) // the new printer is scanned at once
      const first = otherScans.length
      await page.clock.runFor(12_000)
      await expect.poll(() => otherScans.length).toBeGreaterThan(first) // and polled again
    })

    test('an answer that arrives after the change is nobody\'s: no toast, no polling for the old printer (KAN-7728)', async ({ page, open }) => {
      const join = await holdJoin(page)
      const oldCalls: string[] = []
      await open('/wifi')
      const dialog = await openJoinDialog(page)
      await dialog.getByTestId('wifi-key').fill('correct horse')
      await dialog.getByTestId('wifi-connect').click()
      await expect.poll(() => join.posted()).toBe(1)

      await switchPrinter(page)
      await page.clock.runFor(2000)
      page.on('request', r => { if (r.url().includes('/server/aux/wifi/') && !r.url().startsWith(OTHER)) oldCalls.push(r.url()) })
      join.release()
      await page.waitForTimeout(1500) // the toast would show now; the fake clock has not yet taken it away
      expect(await page.getByText('Sucessfully Connected', { exact: false }).count()).toBe(0) // now, not "eventually": a toast would vanish by itself
      await page.clock.runFor(15_000)
      expect(oldCalls).toEqual([])
    })
  })
})
