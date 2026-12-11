import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test, expect, PRINTER, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const mainPages = [
  ['/', '.printers'],
  ['/library', 'library-page'],
  ['/account/appearance', 'account-page'],
  [PRINTER, 'overview-page'],
  [PRINTER + '/jobs', 'jobs-page'],
  [PRINTER + '/control', 'control-page'],
  [PRINTER + '/slice', 'slice-view'],
  [PRINTER + '/settings', 'settings-page']
]

for (const [path, pageId] of mainPages) {
  test(`no page footer bar on ${path}`, async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await page.goto(path)
    await ready(page)
    const mainPage = path === '/' ? page.locator(pageId) : page.getByTestId(pageId)
    await expect(mainPage).toBeVisible()
    await expect(page.locator('.v-footer')).toHaveCount(0)
  })
}

for (const signedIn of [false, true]) {
  test.describe(signedIn ? 'signed in' : 'signed out', () => {
    test.use({ signedIn })

    test('Settings › About shows the deployed version and opens Licences', async ({ page }) => {
      await usePrinter(page, PRESETS.idleHomed())
      await page.goto('/')
      await ready(page)
      await page.getByTestId(signedIn ? 'account' : 'topbar-more').click()
      const menu = signedIn
        ? page.getByRole('menu', { name: 'Account', exact: true })
        : page.getByTestId('signed-out-menu')
      await expect(menu).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: 'About', exact: true })).toHaveCount(0)

      await page.goto(PRINTER + '/settings')
      await ready(page)
      await page.getByTestId('settings-about').click()
      await expect(page).toHaveURL(/#about$/)
      await expect(page.getByTestId('page-title')).toHaveText('About')

      const commit = (process.env.FLUIDD_BUILD_COMMIT || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })).trim()
      const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
      const pane = page.getByTestId('settings-pane')
      const deployedVersion = pane.getByTestId('about-version')
      await expect(deployedVersion).toBeVisible()
      await expect(deployedVersion).toHaveText(`Muon3D Control v${version}-${commit.slice(0, 7)}`)
      await expect(deployedVersion).toHaveAttribute('data-build-commit', commit)

      const licences = pane.getByRole('link', { name: 'Licences', exact: true })
      const [licencesPage] = await Promise.all([page.waitForEvent('popup'), licences.click()])
      await expect(licencesPage.getByRole('heading', { name: 'Licences', exact: true })).toBeVisible()
    })
  })
}
