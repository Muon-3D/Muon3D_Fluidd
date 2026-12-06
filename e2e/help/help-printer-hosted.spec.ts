import { readFileSync } from 'node:fs'
import type { Page, TestInfo } from '@playwright/test'
import type Vue from 'vue'
import { expectNoA11yViolations } from '../a11y'
import { HelpState, serveHelp } from '../fakes/help'
import { expect, ready, test as controlTest } from '../fixtures'
import { E2E_HELP_MOCK_PORT, E2E_HELP_PORT } from '../ports'
import { useAppearance } from '../theme'

const test = controlTest.extend({
  printerAddress: async ({ page, printerHosted }, use) => {
    await page.route('**/config.json', route => {
      const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
      config.hosted = !printerHosted
      config.endpoints = [`http://localhost:${E2E_HELP_MOCK_PORT}`]
      return route.fulfill({ json: config })
    })
    await use()
  }
})

async function captureHelpScreenshot (page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), scale: 'css' })
}

test.describe('printer-hosted Control', () => {
  // The same flag-on build is served on an address outside the cloud allow-list.
  test.use({ printerHosted: true, baseURL: `http://127.0.0.1:${E2E_HELP_PORT}` })

  for (const theme of ['dark', 'light'] as const) {
    test.describe(theme, () => {
      test('help absent on printer origin', async ({ page }, testInfo) => {
        await useAppearance(page, theme)
        await page.goto('/help')
        await ready(page)
        await expect(page.getByText('404 Not Found')).toBeVisible()
        await expect(page.getByTestId('help-placeholder')).toHaveCount(0)
        await captureHelpScreenshot(page, testInfo, 'printer-origin')
      })
    })
  }
})

test('the help suite runs in en-GB and Europe/London', async ({ page }) => {
  const { locale, timeZone } = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions())
  expect(locale).toBe('en-GB')
  expect(timeZone).toBe('Europe/London')
})

test('15.1 registers eight printer-independent help routes before the global fallback', async ({ page }) => {
  await page.goto('/help')
  await ready(page)
  const routes = await page.locator('#app').evaluate(element => {
    const { $router } = (element as HTMLElement & { __vue__: Vue }).__vue__
    return $router.getRoutes()
      .filter(route => route.path.startsWith('/help') || route.path === '*')
      .map(route => ({ path: route.path, name: route.name, printerIndependent: route.meta?.printerIndependent }))
  })

  const area = '/help/:area(account|printer|prints|control|app|library|warranty)'
  expect(routes).toEqual([
    ...[
      ['/help', 'HelpHome'],
      ['/help/assistant', 'HelpAssistant'],
      ['/help/warranty/new', 'WarrantyNew'],
      ['/help/warranty/:claimId(W-[0-9A-HJKMNP-TV-Z]{5})', 'WarrantyClaim'],
      [area, 'HelpTriage'],
      [`${area}/:topic`, 'HelpTriageTopic'],
      [`${area}/:topic/:fix`, 'HelpFix'],
      ['/help/:rest(.*)*', 'HelpNotFound']
    ].map(([path, name]) => ({ path, name, printerIndependent: true })),
    expect.objectContaining({ path: '*' })
  ])
})

test.describe('themes', () => {
  for (const theme of ['dark', 'light'] as const) {
    test.describe(theme, () => {
      test.beforeEach(async ({ page }) => {
        await useAppearance(page, theme)
      })

      test('15.1 printer area renders its placeholder', async ({ page }, testInfo) => {
        await page.goto('/help/printer')
        await ready(page)
        await expect(page.getByTestId('help-placeholder')).toHaveText('HelpTriage')
        await captureHelpScreenshot(page, testInfo, 'printer-area')
      })

      for (const path of ['/help/nowhere', '/help/printer/a/b/c']) {
        test.describe(path, () => {
          test('15.1 unknown area and too-deep paths show the not-found card (themes: dark, light; desktop, phone; axe)', async ({ page }, testInfo) => {
            await page.goto(path)
            await ready(page)
            await expect(page.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
            const background = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3d-bg').trim())
            expect(background).not.toBe('')
            await expect(page.getByRole('heading', { name: 'We couldn’t find that help page.' })).toBeVisible()
            await expect(page.getByText('It may have moved.')).toBeVisible()
            await expect(page.getByRole('link', { name: 'Go to Help' })).toHaveAttribute('href', '/help')
            await expect(page.getByText('404 Not Found')).toHaveCount(0)
            await expectNoA11yViolations(page, { include: '.muon-main' })
            await captureHelpScreenshot(page, testInfo, 'not-found')
          })
        })
      }
    })
  }
})

test('15.1 Go to Help opens the Help home', async ({ page }) => {
  await page.goto('/help/nowhere')
  await page.getByRole('link', { name: 'Go to Help' }).click()
  await expect(page).toHaveURL('/help')
  await expect(page.getByTestId('help-placeholder')).toHaveText('HelpHome')
})

for (const [path, name] of [
  ['/help/assistant', 'HelpAssistant'],
  ['/help/warranty/new', 'WarrantyNew'],
  ['/help/warranty/W-7K2QD', 'WarrantyClaim'],
  ['/help/printer/software', 'HelpTriage'],
  ['/help/printer/software/home-wifi', 'HelpFix']
]) {
  test(`15.1 ${path} renders the ${name} placeholder`, async ({ page }) => {
    await page.goto(path)
    await ready(page)
    await expect(page.getByTestId('help-placeholder')).toHaveText(name)
  })
}

test('15.1 help API fake serves frame data and per-route failures', async ({ page }) => {
  const help = new HelpState()
  await serveHelp(page, help)
  await page.goto('/help')
  await expect(page.getByTestId('help-placeholder')).toHaveText('HelpHome')
  expect(help.seen).toEqual([])

  const tree = await page.evaluate(async () => {
    const response = await fetch('/v1/help/tree')
    return { status: response.status, etag: response.headers.get('etag'), body: await response.json() }
  })
  expect(tree.status).toBe(200)
  expect(tree.etag).toBe(`"${help.tree.version}"`)
  expect(tree.body.most_read).toHaveLength(2)

  help.errors['GET /tree'] = { status: 429, code: 'rate_limited', retryAfter: 60 }
  const failure = await page.evaluate(async () => {
    const response = await fetch('/v1/help/tree')
    return { status: response.status, retryAfter: response.headers.get('retry-after'), body: await response.json() }
  })
  expect(failure).toMatchObject({
    status: 429,
    retryAfter: '60',
    body: { status: 429, code: 'rate_limited', retry_after_s: 60 }
  })
})

function helpRequest (page: Page, path: string, method = 'GET', body?: Record<string, unknown>) {
  return page.evaluate(async ({ path, method, body }) => {
    const response = await fetch(`/v1/help${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    return { status: response.status, body: response.status === 204 ? null : await response.json() }
  }, { path, method, body })
}

test.describe('help API fake state', () => {
  const address = { name: 'Alex Morgan', line1: '1 Test Lane', line2: '', city: 'London', postcode: 'SW1A 1AA', country: 'GB' }

  test.beforeEach(async ({ page }) => {
    await serveHelp(page, new HelpState())
    await page.goto('/help')
  })

  test('15.2 assistant messages persist both turns and increment usage', async ({ page }) => {
    const { body: { session_id: sessionId } } = await helpRequest(page, '/assistant/sessions', 'POST', {})
    const sessionPath = `/assistant/sessions/${sessionId}`
    const { body: before } = await helpRequest(page, sessionPath)
    const text = 'The printer drops off Wi-Fi.'
    const sent = await helpRequest(page, '/assistant/messages', 'POST', { session_id: sessionId, text, pow: null })
    expect(sent.status).toBe(200)
    expect(sent.body.message.role).toBe('assistant')

    const { body: after } = await helpRequest(page, sessionPath)
    const expectedLimits = {
      session: { used: 5, max: 10 },
      account: { used: 10, max: 30 },
      network: { used: 32, max: 200 }
    }
    expect(after.transcript).toEqual([
      ...before.transcript,
      expect.objectContaining({ role: 'user', text }),
      sent.body.message
    ])
    expect(sent.body.limits).toEqual(expectedLimits)
    expect(after.limits).toEqual(expectedLimits)
  })

  test('15.3 warranty address round-trips without an extra wrapper', async ({ page }) => {
    expect((await helpRequest(page, '/warranty/address', 'PUT', { address })).status).toBe(204)
    expect(await helpRequest(page, '/warranty/address')).toEqual({ status: 200, body: { address } })
  })

  test('15.3 a created warranty claim reads back as received', async ({ page }) => {
    const request = {
      printer_id: 'prn_workshop',
      description: 'The printer drops off Wi-Fi.',
      address,
      attach: { session_id: null, report_ids: [] }
    }
    const created = await helpRequest(page, '/warranty-claims', 'POST', request)
    expect(created.status).toBe(201)
    expect(created.body.state).toBe('received')

    const details = await helpRequest(page, `/warranty-claims/${created.body.id}`)
    expect(details.status).toBe(200)
    expect(details.body).toMatchObject({
      id: created.body.id,
      state: 'received',
      steps: expect.arrayContaining([{ key: 'received', at: created.body.created_at }, { key: 'assessing', at: null }])
    })
    const claims = await helpRequest(page, '/warranty-claims')
    expect(claims.body.items).toContainEqual(expect.objectContaining({ id: created.body.id, state: 'received' }))

    const duplicate = await helpRequest(page, '/warranty-claims', 'POST', {
      ...request,
      address: { ...address, line1: '2 Test Lane' }
    })
    expect(await helpRequest(page, '/warranty/address')).toEqual({ status: 200, body: { address } })
    const printers = await helpRequest(page, '/warranty/printers')
    expect(printers.body.items).toContainEqual(expect.objectContaining({
      printer_id: request.printer_id,
      open_claim_id: created.body.id
    }))
    expect(duplicate).toMatchObject({
      status: 409,
      body: { status: 409, code: 'claim_open', claim_id: created.body.id }
    })
  })

  test('15.3 a warranty reply without a pending question returns bad_state', async ({ page }) => {
    const reply = await helpRequest(page, '/warranty-claims/W-7K2QD/replies', 'POST', { text: 'Here are more details.' })
    expect(reply).toMatchObject({ status: 409, body: { status: 409, code: 'bad_state' } })
  })
})
