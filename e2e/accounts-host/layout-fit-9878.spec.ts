import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

const sizes = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844 }
]

async function open (page: Page, path: string, heading: string) {
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  await serveAccounts(page, new AccountsFake())
  await page.goto(path)
  await expect(title(page, heading)).toBeVisible({ timeout: 12_000 })
}

async function overflow (page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement
    return { x: doc.scrollWidth - doc.clientWidth, y: doc.scrollHeight - doc.clientHeight }
  })
}

for (const { width, height } of sizes) {
  test.describe(`${width}x${height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height })
    })

    test('sign-in column is at most 420 px and nothing overflows the document', async ({ page }) => {
      await open(page, '/signin?client=fluidd', 'Sign in')
      const column = (await page.locator('.auth-col').boundingBox())!
      expect(column.width).toBeLessThanOrEqual(420)
      expect(column.x + column.width).toBeLessThanOrEqual(width)
      expect(await overflow(page)).toEqual({ x: 0, y: 0 })
    })

    test('sign-up has no document scroll bar and its footer is reachable, with no step label', async ({ page }) => {
      await open(page, '/signup?client=fluidd', 'Create your account')
      const column = (await page.locator('.auth-col').boundingBox())!
      expect(column.width).toBeLessThanOrEqual(420)
      expect((await overflow(page)).x).toBe(0)
      if (width >= 768) expect((await overflow(page)).y).toBe(0)
      await expect(page.getByText(/Step \d of 3|Layer 0\d/)).toHaveCount(0)
      const footer = page.locator('.auth-foot')
      await footer.scrollIntoViewIfNeeded()
      const box = (await footer.boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(height + 1)
      await expect(footer.getByRole('link', { name: /Privacy/ })).toBeVisible()
    })
  })
}
