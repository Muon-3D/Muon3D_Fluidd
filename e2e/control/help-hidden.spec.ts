import { expect, ready, test } from '../fixtures'
import { useAppearance } from '../theme'

for (const theme of ['dark', 'light'] as const) {
  test.describe(theme, () => {
    test('help routes absent with flag off', async ({ page }, testInfo) => {
      const requests: string[] = []
      await page.route(/\/v1\/help(?:[/?#]|$)/, async route => {
        requests.push(route.request().url())
        await route.abort()
      })
      if (testInfo.project.name === 'desktop') {
        await page.setViewportSize({ width: 1280, height: 900 })
      }
      await useAppearance(page, theme)
      await page.goto('/help')
      await ready(page)
      await expect(page.getByText('404 Not Found')).toBeVisible()
      await expect(page.getByTestId('help-placeholder')).toHaveCount(0)
      expect(requests).toEqual([])
      const path = testInfo.outputPath('help-flag-off.png')
      await page.screenshot({ path, scale: 'css' })
      await testInfo.attach('help-flag-off', { path, contentType: 'image/png' })
    })
  })
}
