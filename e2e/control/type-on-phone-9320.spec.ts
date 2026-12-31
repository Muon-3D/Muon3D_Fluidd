/**
 * /type: "Type on your phone" (KAN-9320 part b). The printer's screen shows a QR
 * while a keyboard is open; the phone types into it. The printer is faked behind
 * page.route on the page's own origin, as the printer-served /setup page sees it.
 * Contract: server.muon.panel.keyboard_text / keyboard_submit, state.keyboard.
 */
import type { Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { checkMaskedKey, checkPhoneField } from './wifi-field'

const K = 'abcdefghijklmnopqrstuv'
const P = 'f'.repeat(64)

interface Fake {
  keyboard: Record<string, unknown> | null
  calls: Array<{ method: string, params: Record<string, unknown> }>
  /** Error code the next text/submit answers with. */
  fail: string | null
}

async function fakePrinter (page: Page, keyboard: Fake['keyboard']): Promise<Fake> {
  const fake: Fake = { keyboard, calls: [], fail: null }
  await page.route('**/websocket*', route => route.abort())
  await page.route('**/access/oneshot_token', route => route.fulfill({ status: 404, json: {} }))
  await page.route('**/server/muon/panel/state', route => route.fulfill({ json: { result: { seq: 1, screen: 'wifi', params: {}, modal: null, busy: false, updated_at: 1, keyboard: fake.keyboard } } }))
  await page.route('**/server/muon/panel/keyboard_*', route => {
    const body = route.request().postDataJSON()
    const method = new URL(route.request().url()).pathname.replace('/server/muon/panel/', 'server.muon.panel.')
    fake.calls.push({ method, params: body })
    if (!fake.keyboard || fake.keyboard.k !== body.k) return route.fulfill({ json: { result: { ok: false, error: 'keyboard_closed' } } })
    if (fake.fail) return route.fulfill({ json: { result: { ok: false, error: fake.fail } } })
    return route.fulfill({ json: { result: { ok: true, length: 3 } } })
  })
  return fake
}

const kb = (over: Record<string, unknown> = {}) => ({ k: K, kind: 'text', label: 'Printer name', title: 'Name your printer', min_len: 2, max_len: 12, length: 0, ...over })

const open = async (page: Page, query = `p=${P}&k=${K}`) => {
  await page.goto(`/type?${query}`)
  await ready(page)
}
const input = (page: Page) => page.getByTestId('type-input')
const status = (page: Page) => page.getByTestId('type-status')

test('types into the open keyboard: the whole text, debounced, then Send', async ({ page }) => {
  const fake = await fakePrinter(page, kb())
  await open(page)
  await expect(page).toHaveTitle('Control · Type on your phone')
  await expect(page.locator('h1')).toHaveText('Name your printer')
  await expect(page.getByText('Printer name', { exact: true })).toBeVisible()
  await expect(input(page)).toBeEnabled()
  await expect(input(page)).toHaveAttribute('type', 'text')

  await input(page).pressSequentially('Shop')
  await expect.poll(() => fake.calls.filter(c => c.method === 'server.muon.panel.keyboard_text').length).toBeGreaterThan(0)
  // Typed fast, so far fewer calls than keys, and the last one carries the whole field.
  await expect.poll(() => fake.calls.at(-1)?.params).toEqual({ k: K, text: 'Shop' })
  expect(fake.calls.length).toBeLessThan(4)

  await page.getByTestId('type-send').click()
  await expect.poll(() => fake.calls.at(-1)).toEqual({ method: 'server.muon.panel.keyboard_submit', params: { k: K } })
  await expect(status(page)).toHaveText('Sent')
  // The text is never in the address.
  expect(page.url()).not.toContain('Shop')
})

test('Send retries a refused edit before accepting the field', async ({ page }) => {
  const fake = await fakePrinter(page, kb())
  fake.fail = 'busy'
  await open(page)
  await input(page).fill('Shop')
  await expect(status(page)).toHaveText('Printer is busy, try again')
  fake.fail = null
  await page.getByTestId('type-send').click()
  await expect(status(page)).toHaveText('Sent')
  expect(fake.calls.map(c => c.method)).toEqual([
    'server.muon.panel.keyboard_text', 'server.muon.panel.keyboard_text', 'server.muon.panel.keyboard_submit'
  ])
  expect(fake.calls[1].params).toEqual({ k: K, text: 'Shop' })
})

test('max_len is enforced on the phone too', async ({ page }) => {
  await fakePrinter(page, kb({ max_len: 5 }))
  await open(page)
  await input(page).pressSequentially('abcdefghij')
  await expect(input(page)).toHaveValue('abcde')
})

test('a keyboard with no max_len caps at 128', async ({ page }) => {
  await fakePrinter(page, kb({ max_len: undefined }))
  await open(page)
  await input(page).fill('x'.repeat(200))
  await expect(input(page)).toHaveValue('x'.repeat(128))
})

test('a Wi-Fi key sent to the panel fits on a phone', async ({ page }) => {
  await fakePrinter(page, kb({ kind: 'password', label: 'Wi-Fi password' }))
  await open(page)
  await checkPhoneField(page, input(page))
})

test('a password is masked, with a show toggle, and the text is never stored', async ({ page }) => {
  const fake = await fakePrinter(page, kb({ kind: 'password', label: 'Wi-Fi password', title: 'Join HomeWiFi', max_len: 63 }))
  await open(page)
  await checkMaskedKey(input(page))
  await input(page).fill('hunter2hunter2')
  await page.getByTestId('type-eye').click()
  await expect(page.getByTestId('type-eye')).toHaveAttribute('aria-pressed', 'true')
  await expect(input(page)).toHaveCSS('-webkit-text-security', 'none')
  await expect(input(page)).toHaveAccessibleName(/password.*shown/i)
  await page.getByTestId('type-eye').click()
  await checkMaskedKey(input(page))
  await expect.poll(() => fake.calls.at(-1)?.params.text).toBe('hunter2hunter2')
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))
  expect(stored).not.toContain('hunter2')
  expect(page.url()).not.toContain('hunter2')
})

test('console and errors never carry the typed text', async ({ page }) => {
  const seen: string[] = []
  page.on('console', m => seen.push(m.text()))
  page.on('pageerror', e => seen.push(e.message))
  const fake = await fakePrinter(page, kb({ kind: 'password' }))
  fake.fail = 'too_long'
  await open(page)
  await input(page).fill('zzsecretzz')
  await expect(status(page)).toHaveText("That's too long for this field.")
  expect(seen.join('\n')).not.toContain('zzsecretzz')
})

test.describe('refusals say what to do', () => {
  const cases: Array<[string, string]> = [
    ['too_short', 'At least 2 characters'],
    ['busy', 'Printer is busy, try again'],
    ['forbidden', "This phone isn't allowed to type on this printer."],
    ['invalid_text', "That text has characters this field can't take."],
    ['invalid_op', "Couldn't send"],
    ['brand_new_code', "Couldn't send"]
  ]
  for (const [code, words] of cases) {
    test(code, async ({ page }) => {
      const fake = await fakePrinter(page, kb())
      fake.fail = code
      await open(page)
      await input(page).fill('a')
      await page.getByTestId('type-send').click()
      await expect(status(page)).toHaveText(words)
    })
  }
})

test('a closed keyboard, or another k, says so and disables the field', async ({ page }) => {
  await fakePrinter(page, null)
  await open(page)
  await expect(status(page)).toHaveText('This keyboard is closed')
  await expect(input(page)).toBeDisabled()
  await expect(page.getByTestId('type-send')).toBeDisabled()
})

test('a keyboard with another session k is closed to this page', async ({ page }) => {
  await fakePrinter(page, kb({ k: 'zzzzzzzzzzzzzzzzzzzzzz' }))
  await open(page)
  await expect(status(page)).toHaveText('This keyboard is closed')
  await expect(input(page)).toBeDisabled()
})

test('when the printer closes the keyboard the field empties and locks', async ({ page }) => {
  const fake = await fakePrinter(page, kb({ kind: 'password' }))
  await open(page)
  await input(page).fill('abc')
  fake.keyboard = null
  await expect(status(page)).toHaveText('This keyboard is closed', { timeout: 10_000 })
  await expect(input(page)).toBeDisabled()
  await expect(input(page)).toHaveValue('')
})

test('a link with no usable k says the link is not valid, and calls nothing', async ({ page }) => {
  const fake = await fakePrinter(page, kb())
  await open(page, `p=${P}&k=short`)
  await expect(page.getByTestId('type-blocked')).toContainText("This link isn't valid")
  expect(fake.calls).toHaveLength(0)
})

test('it is a bare page: no printer list, no app shell', async ({ page }) => {
  await fakePrinter(page, kb())
  await open(page)
  await expect(page.locator('.v-navigation-drawer')).toHaveCount(0)
  await expect(page.locator('.v-app-bar, .v-toolbar')).toHaveCount(0)
})
