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
      .map(route => ({ path: route.path, printerIndependent: route.meta?.printerIndependent }))
  })

  const area = '/help/:area(account|printer|prints|control|app|library|warranty)'
  expect(routes).toEqual([
    ...[
      '/help',
      '/help/assistant',
      '/help/warranty/new',
      '/help/warranty/:claimId(W-[0-9A-HJKMNP-TV-Z]{5})',
      area,
      `${area}/:topic`,
      `${area}/:topic/:fix`,
      '/help/:rest(.*)*'
    ].map(path => ({ path, printerIndependent: true })),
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
