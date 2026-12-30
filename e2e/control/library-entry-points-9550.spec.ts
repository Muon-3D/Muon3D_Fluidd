/**
 * KAN-9550: no entry point to Control's embedded /library page is left (the route itself stays, unlinked).
 */
import { test, expect, ready } from '../fixtures'
import { answerConsole } from '../fakes/console'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block' })

test('the G B key goes nowhere', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no keyboard on a phone')
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  const url = page.url()
  await page.keyboard.press('g')
  await page.keyboard.press('b')
  await page.waitForTimeout(400)
  expect(page.url()).toBe(url)
})

test('the command bar offers the external Library only, and the shortcuts sheet does not list G B', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the command bar is the desktop route')
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  await page.getByTestId('command-bar-open').click()
  const bar = page.getByTestId('command-bar')
  // The bar focuses its input after a tick (CommandBar.vue): typing before that lands nowhere.
  const input = bar.locator('input').first()
  await expect(input).toBeFocused()
  await page.keyboard.type('library')
  await expect(input).toHaveValue('library')
  await expect(bar).toContainText('library.muon3d.com')
  await expect(bar).not.toContainText('Go to')
  await page.keyboard.press('Escape')
  await page.keyboard.press('?')
  const sheet = page.getByTestId('keyboard-shortcuts')
  await expect(sheet).toBeVisible()
  await expect(sheet).not.toContainText('Your Library')
})

test('the /library route still loads when opened directly', async ({ page }) => {
  await page.goto('/library', { waitUntil: 'commit' })
  await ready(page)
  await expect(page).toHaveURL(/\/library$/)
  // The printer that is open is printing: its progress stands first, on every page, as it did in the tab's icon.
  await expect(page).toHaveTitle(/^\d+% · Control · Library$/)
  await expect(page.getByTestId('library-page')).toBeVisible()
})

test.describe('printer-hosted Control', () => {
  test.use({ printerHosted: true, signedIn: true })

  test('Printers header and signed-in account menu omit the embedded Library', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('suite-selector')).toBeVisible()
    await expect(page.locator('.app-header a[href^="/library"]')).toHaveCount(0)
    await page.getByTestId('account').click()
    await expect(page.getByTestId('account-manage')).toBeVisible()
    await expect(page.getByText('Your Library', { exact: true })).toHaveCount(0)
    await expect(page.locator('a[href^="/library"]')).toHaveCount(0)
  })

  test('Slice opens the external Library and keeps the current plate open', async ({ page, open, context }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await context.route('https://library.muon3d.com/**', route => route.fulfill({ body: 'Library' }))
    await page.route('**/slicer/embed.html*', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta name="muon3d-embed-hosts" content="'self'">
        <button disabled>Open from Library</button>
        <script>
          const nonce = crypto.randomUUID().replaceAll('-', '')
          const button = document.querySelector('button')
          addEventListener('message', event => {
            if (event.source !== parent || event.data.type !== 'welcome' || event.data.nonce !== nonce) return
            clearInterval(timer)
            const port = event.ports[0]
            button.onclick = () => port.postMessage({ v: 1, id: 1, op: 'library.browse', params: { printer: null } })
            button.disabled = false
          })
          const timer = setInterval(() => parent.postMessage({
            protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'slicer',
            appVersion: '1', nonce, features: ['library']
          }, location.origin), 100)
        </script>`
    }))
    await open('/slice')
    const browse = page.frameLocator('iframe[title="Muon3D Slicer"]').getByRole('button', { name: 'Open from Library' })
    await expect(browse).toBeEnabled()
    const popup = page.waitForEvent('popup', { timeout: 15000 })
    await browse.click()
    await expect(await popup).toHaveURL('https://library.muon3d.com/')
    await expect(page).toHaveURL(/\/boxwood-367a\/slice$/)
    await expect(browse).toBeVisible()
  })

  test('Print next opens the external Library in a new tab', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed(), { database: true })
    await open('/')
    for (const id of ['edit-open', 'widget-sheet-open', 'widget-add-library', 'widget-sheet-close', 'edit-done']) {
      await page.getByTestId(id).click()
    }
    const link = page.locator('[data-cell="library"]').getByRole('link', { name: 'Open Library' })
    await expect(link).toHaveAttribute('href', 'https://library.muon3d.com')
    await expect(link).toHaveAttribute('target', '_blank')
  })

  test('Library settings on the printer direct users to their console settings', async ({ page }) => {
    await page.goto('/account/library')
    await ready(page)
    // #865: /account/library is now /settings/library, and the printer links to the same page on the console.
    await expect(page.getByTestId('account-open-console')).toHaveAttribute('href', /\/settings\/library$/)
    await expect(page.locator('a[href^="/library"]')).toHaveCount(0)
  })

  test('a direct Library URL still opens', async ({ page }) => {
    await page.goto('/library')
    await ready(page)
    await expect(page.getByTestId('library-page')).toBeVisible()
    await expect(page).toHaveURL(/\/library$/)
  })
})

test.describe('console account', () => {
  test.use({ signedIn: true })

  test('enabled Library settings omit the embedded Library link', async ({ page, account, baseURL }) => {
    await page.addInitScript(url => localStorage.setItem('muon.cloud.url', url), baseURL!)
    await page.route(`${baseURL}/v1/**`, route => answerConsole(route, account))
    await page.goto('/account/library')
    await ready(page)
    await expect(page.getByTestId('library-settings-on')).toBeVisible()
    const settings = page.getByTestId('library-settings')
    await expect(settings.locator('a[href^="/library"]')).toHaveCount(0)
    await expect(settings).not.toContainText('Open your Library')
  })
})
