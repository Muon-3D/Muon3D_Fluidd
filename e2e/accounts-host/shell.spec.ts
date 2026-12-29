import { expect, test, type Page } from '@playwright/test'
import { expectTheme, forEachTheme, setTheme } from './themes'

const wordmark = (page: Page) => page.getByText('MUON3D', { exact: true })

forEachTheme(() => {
  test('shell /signin renders the wordmark with no inline script', async ({ page }) => {
    await page.goto('/signin')
    await expect(wordmark(page)).toBeVisible()
    await expect(page.locator('script:not([src])')).toHaveCount(0)
  })

  test('shell unknown path shows Page not found', async ({ page }) => {
    await page.goto('/anything-else')
    const header = page.locator('header[data-muon-bar=account]')
    await expect(header).toHaveCount(1)
    await expect(header.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
    await header.getByRole('button', { name: 'Muon3D Account: switch product' }).click()
    await expect(header.getByRole('menuitem')).toHaveCount(5)
    await page.keyboard.press('Escape')
    await expect(header.getByRole('menu')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Go to sign-in', exact: true })).toHaveAttribute('href', '/signin')
  })
})

test('shell theme dark sets --m3d-bg to the dark page grey on the body', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/signin')
  await expect(wordmark(page)).toBeVisible()
  await expectTheme(page, 'dark')

  await page.evaluate(() => localStorage.setItem('muon3d.theme', 'dark'))
  await page.reload()
  await expect(wordmark(page)).toBeVisible()
  await expectTheme(page, 'dark')

  await test.step('auto follows prefers-color-scheme', async () => {
    await setTheme(page, 'auto')
    await page.reload()
    await expect(wordmark(page)).toBeVisible()
    await expectTheme(page, 'light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expectTheme(page, 'dark')
  })
})

test('shell theme light sets --m3d-bg to #f2f2f7 on the body', async ({ page }) => {
  await setTheme(page, 'light')
  await page.goto('/signin')
  await expect(wordmark(page)).toBeVisible()
  await expectTheme(page, 'light')
})

test('shell /sign-in redirects to /signin keeping the query', async ({ page }) => {
  const query = '?client=fluidd&return=%2Fauthorize%3Fa%3D1'
  await page.goto(`/sign-in${query}`)
  await expect(page).toHaveURL(`/signin${query}`)
})

test('shell Krona One loads from the public fonts path', async ({ page }) => {
  await expectFont(page, '18px "Krona One"', /^\/fonts\/krona-one-latin-400-normal\.woff2$/)
})

test('shell Inter Variable loads', async ({ page }) => {
  await expectFont(page, '16px "Inter Variable"', /\/inter-latin-opsz-normal\.woff2$/)
})

async function expectFont (page: Page, font: string, fontPath: RegExp) {
  const [response, result] = await Promise.all([
    page.waitForResponse(response => fontPath.test(new URL(response.url()).pathname)),
    (async () => {
      await page.goto('/signin')
      await expect(wordmark(page)).toBeVisible()
      return page.evaluate(async font => {
        const faces = await document.fonts.load(font)
        return { n: faces.length, ok: document.fonts.check(font) }
      }, font)
    })()
  ])

  expect(result.n).toBeGreaterThanOrEqual(1)
  expect(result.ok).toBe(true)
  expect(response.status()).toBe(200)
}
