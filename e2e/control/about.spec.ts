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

test('About exposes the deployed version and the licences from the signed-out menu', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  await page.getByTestId('topbar-more').click()
  await page.getByRole('menuitem', { name: 'About', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'About', exact: true })
  await expect(dialog).toBeVisible()

  const commit = (process.env.FLUIDD_BUILD_COMMIT || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })).trim()
  const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  const deployedVersion = page.locator('[data-tid="about-version"]')
  await expect(deployedVersion).toBeVisible()
  await expect(deployedVersion).toHaveText(`Muon3D Control v${version}-${commit.slice(0, 7)}`)
  await expect(deployedVersion).toHaveAttribute('data-build-commit', commit)

  const licences = dialog.getByRole('link', { name: 'Licences' })
  const [licencesPage] = await Promise.all([page.waitForEvent('popup'), licences.click()])
  await expect(licencesPage.getByRole('heading', { name: 'Licences', exact: true })).toBeVisible()
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test('About is available from the account menu', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await page.getByTestId('account').click()
    await page.getByRole('menuitem', { name: 'About', exact: true }).click()
    await expect(page.getByTestId('about-version')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Licences', exact: true })).toBeVisible()
  })
})
