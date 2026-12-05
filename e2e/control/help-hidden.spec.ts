import { expect, ready, test } from '../fixtures'
import { useAppearance } from '../theme'

for (const theme of ['dark', 'light'] as const) {
  test(`help routes absent with flag off (${theme})`, async ({ page }) => {
    const requests: string[] = []
    await page.route('**/v1/help/**', async route => {
      requests.push(route.request().url())
      await route.abort()
    })
    await useAppearance(page, theme)
    await page.goto('/help')
    await ready(page)
    await expect(page.getByText('404 Not Found')).toBeVisible()
    await expect(page.getByTestId('help-placeholder')).toHaveCount(0)
    expect(requests).toEqual([])
  })
}
