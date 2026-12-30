import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

for (const signedIn of [false, true]) test.describe(signedIn ? 'Member' : 'Guest', () => {
  test.use({ signedIn, serviceWorkers: 'block' })
  test('Discover in products and Library first under the account card', async ({ page, account, baseURL, context }) => {
    await serveConsoleHere(page, account, new URL(baseURL!).origin)
    await page.goto('/settings/appearance')
    await ready(page)
    await page.getByTestId('suite-selector').click()
    await expect(page.getByTestId('suite-item-discover')).toHaveAttribute('href', 'https://library.muon3d.com/discover')
    await expect(page.getByTestId('suite-item-library')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByTestId(signedIn ? 'account' : 'topbar-more').click()
    const row = page.getByTestId('account-library')
    await expect(row).toHaveAccessibleName('Library Your files and projects, opens in a new tab')
    await expect(row).toHaveAttribute('href', 'https://library.muon3d.com/')
    expect(await row.evaluate(el => el.parentElement!.firstElementChild === el)).toBe(true)
    const root = 'https://library.muon3d.com/'
    await context.route(root, route => route.fulfill({ contentType: 'text/html', body: '<title>Library</title>' }))
    const [tab] = await Promise.all([context.waitForEvent('page'), row.click()])
    await expect(tab).toHaveURL(root)
    await expect(page).toHaveURL(/settings\/appearance/)
    await tab.close()
  })
})
