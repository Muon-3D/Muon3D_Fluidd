import { expect, test } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { usePrinter } from './printer'

const printer = {
  id: 'mockendpointboxwood367a',
  name: 'Boxwood',
  model: 'M1',
  online: true,
  linked_at: 1
}

test('signed out gives no printer-specific access details', async ({ page, open }) => {
  await open('/overview')
  await page.getByTestId('topbar-more').click()
  await expect(page.getByTestId('signed-out-menu')).toBeVisible()
  await expect(page.getByTestId('menu-remote')).toContainText('Per printer')
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test.beforeEach(async ({ page, account, baseURL }) => {
    await serveConsoleHere(page, account, new URL(baseURL!).origin)
  })

  test('owner sees the state and can open People and access', async ({ page, account, open }) => {
    account.printers = [{ ...printer, shared: false }]
    await usePrinter(page, {}, { components: ['database', 'file_manager', 'klippy_apis', 'authorization', 'muon_access'] })
    await open('/overview')
    await page.getByTestId('account').click()
    const remote = page.getByTestId('menu-remote')
    await expect(remote).toContainText('Reachable')
    await expect(remote).toHaveAttribute('href', /\/settings#access$/)
    await expect(remote).toHaveCSS('height', '32px')
    await expect(remote).toHaveCSS('font-size', '13px')
    await remote.click()
    await expect(page).toHaveURL(/\/settings#access$/)
    await expect(page.getByTestId('pa-unlink-button')).toBeVisible()
  })

  test('shared operator sees the state read-only', async ({ page, account, open }) => {
    account.printers = [{ ...printer, shared: true, role: 'operator' }]
    await open('/overview')
    await page.getByTestId('account').click()
    const remote = page.getByTestId('menu-remote')
    await expect(remote).toContainText('Reachable')
    await expect(remote).toHaveAttribute('aria-disabled', 'true')
    await expect(remote).not.toHaveAttribute('href')
  })
})
