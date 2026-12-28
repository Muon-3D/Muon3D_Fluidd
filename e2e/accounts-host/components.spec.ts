import { join } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { forEachTheme } from './themes'

async function tokenBackground (locator: Locator, token: string) {
  return locator.evaluate((element, property) => {
    const sample = document.createElement('span')
    sample.style.backgroundColor = property.startsWith('--') ? `var(${property})` : property
    element.append(sample)
    const color = getComputedStyle(sample).backgroundColor
    sample.remove()
    return color
  }, token)
}

forEachTheme(theme => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
    await page.goto('/__layout')
  })

  test('Sign-in buttons use the screen size with 18 px side padding and a 9 px icon gap', async ({ page }, testInfo) => {
    for (const name of ['Continue', 'Try again']) {
      const button = page.getByRole('button', { name, exact: true })
      await expect(button).toHaveCSS('height', testInfo.project.name === 'host-phone' ? '50px' : '44px', { timeout: 5000 })
      await expect(button).toHaveCSS('padding-left', '18px')
      await expect(button).toHaveCSS('padding-right', '18px')
      await expect(button).toHaveCSS('column-gap', '9px')
      await expect(button.locator('svg')).toHaveCSS('width', '18px')
    }
  })

  test('L-14 field well is 52 px tall', async ({ page }) => {
    const field = page.locator('.auth-field__well').first()
    await expect(field).toHaveCSS('height', '52px', { timeout: 5000 })
    await expect(field).toHaveCSS('border-radius', '14px')
    await expect(field).toHaveCSS('background-color', await tokenBackground(field, '--m3d-fill'))
    await expect(page.getByText('Sample password', { exact: true })).toHaveCSS('font-weight', '600')
    await expect(page.getByText('Sample password', { exact: true })).toHaveCSS('font-size', '13px')
    const password = page.getByLabel('Sample password', { exact: true })
    await expect(password).toHaveAttribute('aria-invalid', 'true')
    await expect(password).toHaveAccessibleDescription('Enter your password. Use the password for this account.')
    await expect(password).toHaveAttribute('type', 'password')
    await page.getByRole('button', { name: 'Show' }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await expect(page.getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('L-10 secondary button uses the fill token', async ({ page }) => {
    const button = page.getByRole('button', { name: 'Try again', exact: true })
    await expect(button).toBeVisible({ timeout: 5000 })
    await expect(button).toHaveCSS('background-color', await tokenBackground(button, '--m3d-fill'))
    const loading = page.getByRole('button', { name: 'Checking', exact: true })
    await expect(loading).toHaveAttribute('aria-busy', 'true')
    await loading.evaluate((button: HTMLButtonElement) => button.click())
    await expect(page.getByText('Unexpected click')).toHaveCount(0)
    const disabled = page.getByRole('button', { name: 'Resend code', exact: true })
    await expect(disabled).toHaveAttribute('aria-disabled', 'true')
    await disabled.focus()
    await expect(disabled).toBeFocused()
  })

  test('Primary action uses the theme foreground and accent', async ({ page }) => {
    const button = page.getByRole('button', { name: 'Continue', exact: true })
    await expect(button).toHaveCSS('color', theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)', { timeout: 5000 })
    const accent = theme === 'light' ? 'color-mix(in srgb, var(--m3d-accent) 96%, black)' : 'var(--m3d-accent)'
    await expect(button).toHaveCSS('background-color', await tokenBackground(button, accent))
  })

  test('5.7 code boxes are 56 px tall and span the column', async ({ page }) => {
    const group = page.getByRole('group', { name: '6-digit code' })
    const digits = group.getByRole('textbox')
    await expect(digits).toHaveCount(6, { timeout: 5000 })
    await expect(digits.first()).toHaveCSS('height', '56px')
    await expect(digits.first()).toHaveCSS('font-size', '22px')
    await expect(digits.first()).toHaveCSS('border-radius', '14px')
    const row = (await group.boundingBox())!
    const first = (await digits.first().boundingBox())!
    const last = (await digits.last().boundingBox())!
    expect(row.width).toBeCloseTo((await page.locator('.layout-probe').boundingBox())!.width)
    expect(first.x).toBeCloseTo(row.x)
    expect(last.x + last.width).toBeCloseTo(row.x + row.width)
  })

  test('an alert that is still fading in is audited as it ends up (KAN-13012)', async ({ page }) => {
    // The audit runs after each test (themes.ts). With a fade this slow it always met the alert half-faded.
    await page.addStyleTag({ content: ':root, body { --m3d-motion-fast: 60s !important; }' })
    const alert = page.getByRole('alert').filter({ hasText: 'We could not sign you in.' })
    await expect(alert).toBeVisible({ timeout: 5000 })
    await expect.poll(() => alert.evaluate(element => element.getAnimations({ subtree: true }).some(a => a.playState === 'running'))).toBe(true)
  })

  test('5.11 alerts announce status and copy the code and request ID', async ({ page, context }, testInfo) => {
    await expect(page.getByRole('alert').getByText('We could not sign you in.')).toBeVisible({ timeout: 5000 })
    await expect(page.getByRole('status').getByText('Check your email for the code.')).toBeVisible()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const name = `${testInfo.project.name}-${theme}-controls.png`
    // The flag-on workflow already collects screenshots of the layout probe here.
    const path = join(testInfo.project.outputDir, `layout-motion-controls-${testInfo.project.name}-${theme}`, name)
    await page.screenshot({
      path,
      fullPage: true,
      scale: 'css',
      animations: 'disabled',
      style: '.auth-page { height: auto; min-height: 100dvh; }'
    })
    await testInfo.attach(name, { path, contentType: 'image/png' })
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.getByRole('button', { name: 'Copy' }).click()
    await expect(page.getByRole('status').filter({ hasText: /^Copied$/ })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('sign_in_failed sample-request')
  })

  test('5.8 provider grid is 2 columns under 560 px and 4 from 560 px', async ({ page }) => {
    await page.goto('/__layout?identity')
    const grid = page.getByRole('group', { name: 'All providers', exact: true })
    const buttons = grid.getByRole('button')
    await expect(buttons).toHaveCount(4, { timeout: 5000 })
    for (const [width, firstRow] of [[559, 2], [560, 4]]) {
      await grid.evaluate((element, width) => { element.style.width = `${width}px` }, width)
      const rows = await buttons.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top))
      expect(rows.filter(row => row === rows[0])).toHaveLength(firstRow)
    }
    await grid.evaluate(element => { element.style.width = '' })
  })

  test('L-05 no provider label is clipped at 1440 and 390 px', async ({ page }) => {
    await page.goto('/__layout?identity')
    const grid = page.getByRole('group', { name: 'All providers', exact: true })
    const buttons = grid.getByRole('button')
    await expect(buttons).toHaveCount(4, { timeout: 5000 })
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const labels = buttons.locator('.pg-label')
    const measure = () => labels.evaluateAll(elements => elements.map(element => ({
      text: (element as HTMLElement).innerText,
      fits: element.scrollWidth <= element.clientWidth
    })))
    await expect.poll(measure).toEqual(['Google', 'GitHub', 'Microsoft', 'Apple'].map(text => ({ text, fits: true })))

    for (const width of [231, 232, 400]) {
      await grid.evaluate((element, width) => { element.style.width = `${(width === 400 ? 4 * width + 30 : 2 * width + 10)}px` }, width)
      await expect.poll(measure).toEqual(['Google', 'GitHub', 'Microsoft', 'Apple'].map(name => ({
        text: width >= 232 ? `Continue with ${name}` : name,
        fits: true
      })))
    }
    await grid.evaluate(element => { element.style.width = '' })
  })

  test('disabled providers have no pointer, hover, or press styles', async ({ page }) => {
    await page.goto('/__layout?identity')
    const providers = page.getByRole('group', { name: 'Provider availability', exact: true })
    const google = providers.getByRole('button', { name: 'Continue with Google, last used', exact: true })
    const apple = providers.getByRole('button', { name: 'Continue with Apple', exact: true })
    const soon = providers.getByRole('button', { name: 'Continue with Microsoft', exact: true })

    await apple.hover()
    await expect(apple).toHaveCSS('cursor', 'pointer')
    await expect(apple).toHaveCSS('filter', /^brightness/)

    await page.route('**/oauth/google/start?*', route => route.fulfill({ status: 204 }))
    await google.click()
    await expect(apple).toBeDisabled()
    await expect(soon).toBeDisabled()

    for (const provider of [apple, soon]) {
      await provider.hover()
      await expect(provider).not.toHaveCSS('cursor', 'pointer')
      await expect(provider).toHaveCSS('filter', 'none')
      await page.mouse.down()
      try {
        await expect(provider).toHaveCSS('transform', 'none')
      } finally {
        await page.mouse.up()
      }
    }
  })

  test('L-19 only the Last used badge is uppercase', async ({ page }, testInfo) => {
    await page.goto('/__layout?identity')
    const providers = page.getByRole('group', { name: 'Provider availability', exact: true })
    const google = providers.getByRole('button', { name: 'Continue with Google, last used', exact: true })
    const badge = google.getByText('Last used', { exact: true })
    await expect(badge).toHaveCSS('text-transform', 'uppercase', { timeout: 5000 })
    await expect(badge).toHaveCSS('color', 'rgb(0, 0, 0)')
    const soon = providers.getByRole('button', { name: 'Continue with Microsoft', exact: true }).getByText('Soon', { exact: true })
    await expect(soon).toHaveCSS('text-transform', 'none')
    await expect(soon).toHaveCSS('font-size', '11px')

    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const name = `${testInfo.project.name}-${theme}-identity.png`
    const path = join(testInfo.project.outputDir, `layout-motion-identity-${testInfo.project.name}-${theme}`, name)
    await page.screenshot({
      path,
      fullPage: true,
      scale: 'css',
      animations: 'disabled',
      style: '.auth-page { height: auto; min-height: 100dvh; }'
    })
    await testInfo.attach(name, { path, contentType: 'image/png' })
  })
})
