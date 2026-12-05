import { expectNoA11yViolations } from '../a11y'
import { expect, ready, test } from '../fixtures'
import { E2E_HELP_MOCK_PORT, E2E_HELP_PORT } from '../ports'
import { useAppearance } from '../theme'

test.use({ mockPort: E2E_HELP_MOCK_PORT })

test.describe('printer-hosted Control', () => {
  // The same flag-on build is served on an address outside the cloud allow-list.
  test.use({ printerHosted: true, baseURL: `http://127.0.0.1:${E2E_HELP_PORT}` })

  for (const theme of ['dark', 'light'] as const) {
    test(`15.1 help absent on printer origin (${theme})`, async ({ page }) => {
      await useAppearance(page, theme)
      await page.goto('/help')
      await ready(page)
      await expect(page.getByText('404 Not Found')).toBeVisible()
      await expect(page.getByTestId('help-placeholder')).toHaveCount(0)
    })
  }
})

test('15.1 the help suite runs in en-GB and Europe/London', async ({ page }) => {
  const { locale, timeZone } = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions())
  expect(locale).toBe('en-GB')
  expect(timeZone).toBe('Europe/London')
})

test.describe('themes', () => {
  for (const theme of ['dark', 'light'] as const) {
    test.describe(theme, () => {
      test.beforeEach(async ({ page }) => {
        await useAppearance(page, theme)
      })

      test('15.1 printer area renders its placeholder', async ({ page }) => {
        await page.goto('/help/printer')
        await ready(page)
        await expect(page.getByTestId('help-placeholder')).toHaveText('HelpTriage')
      })

      for (const path of ['/help/nowhere', '/help/printer/a/b/c']) {
        test(`15.1 unknown area and too-deep paths show the not-found card at ${path}`, async ({ page }) => {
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
        })
      }
    })
  }
})

test('15.1 known help paths resolve to their placeholders', async ({ page }) => {
  for (const [path, name] of [
    ['/help', 'HelpHome'],
    ['/help/assistant', 'HelpAssistant'],
    ['/help/warranty/new', 'WarrantyNew'],
    ['/help/warranty/W-7K2QD', 'WarrantyClaim'],
    ['/help/printer/software', 'HelpTriage'],
    ['/help/printer/software/home-wifi', 'HelpFix']
  ]) {
    await page.goto(path)
    await expect(page.getByTestId('help-placeholder'), path).toHaveText(name)
  }
})
