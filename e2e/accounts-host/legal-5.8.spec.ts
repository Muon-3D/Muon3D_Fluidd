/**
 * KAN-9557, E02 frame 5.8: the legal pages at /legal/:doc on the accounts host. The footer's Privacy and Terms
 * links used to land on "Page not found"; they open these pages now. Draft text, with the date and version.
 */
import { expect, test } from '@playwright/test'
import { expectNoA11yViolations } from '../a11y'
import { forEachTheme } from './themes'

forEachTheme(() => {
  test('5.8 privacy has its contents, the date and version, and the draft notice', async ({ page }) => {
    await page.goto('/legal/privacy')
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice', exact: true })).toBeVisible()
    await expect(page.locator('[data-tid="legal-updated"]')).toHaveText('Last updated 30 November 2026 · version 1.2')
    await expect(page.getByText('Draft. This text is being reviewed and may change.')).toBeVisible()
    await expect(page.getByText('In short:')).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: '1. Who we are' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: '8. Contact us' })).toBeAttached()
    await expectNoA11yViolations(page)
  })

  test('5.8 every legal document renders with the draft notice', async ({ page }) => {
    for (const [doc, title] of [['terms', 'Terms of service'], ['cookies', 'Cookies'], ['printer-data', 'Printer data'], ['beta-terms', 'Beta terms']]) {
      await page.goto(`/legal/${doc}`)
      await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
      await expect(page.getByText('Draft. This text is being reviewed and may change.')).toBeVisible()
    }
  })

  test('the Library page shows the words people agree to, and is not a draft (KAN-12616)', async ({ page }) => {
    await page.goto('/legal/library')
    await expect(page.getByRole('heading', { level: 1, name: 'The Library: the words you agree to', exact: true })).toBeVisible()
    await expect(page.getByText('If you turn Library storage off, we delete its stored models after 30 days.')).toBeVisible()
    await expect(page.getByText('Draft. This text is being reviewed and may change.')).toHaveCount(0)
    await expectNoA11yViolations(page)
  })

  test('5.8 an unknown document is Page not found', async ({ page }) => {
    await page.goto('/legal/imprint')
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found', exact: true })).toBeVisible()
  })
})

test('5.8 the sign-in footer Privacy and Terms links open the real pages', async ({ page, context }) => {
  await page.goto('/signin')
  for (const [name, path, title] of [['Privacy ↗', '/legal/privacy', 'Privacy notice'], ['Terms ↗', '/legal/terms', 'Terms of service']]) {
    const link = page.getByRole('link', { name })
    await expect(link).toHaveAttribute('href', path)
    const [tab] = await Promise.all([context.waitForEvent('page'), link.click()])
    await expect(tab.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
    await tab.close()
  }
})

test('5.8 Back to sign up shows only with from=signup', async ({ page }) => {
  await page.goto('/legal/terms')
  await expect(page.locator('[data-tid="legal-back"]')).toHaveCount(0)
  await page.goto('/legal/terms?from=signup')
  await expect(page.locator('[data-tid="legal-back"]')).toBeVisible()
})

test('5.8 the legal labels are not uppercase, and the page reads at a 70 character measure', async ({ page }) => {
  await page.goto('/legal/privacy')
  const eyebrow = page.locator('.legal__eyebrow')
  await expect(eyebrow).toHaveText('Legal · Privacy')
  expect(await eyebrow.evaluate(el => getComputedStyle(el).textTransform)).toBe('none')
  expect(await page.locator('.legal__in').evaluate(el => {
    const probe = document.createElement('span')
    probe.style.maxWidth = '70ch'
    el.appendChild(probe)
    const matches = getComputedStyle(el).maxWidth === getComputedStyle(probe).maxWidth
    probe.remove()
    return matches
  })).toBe(true)
})

test('5.8 the left nav on a computer, and On this page as a disclosure on a phone', async ({ page, isMobile }) => {
  await page.goto('/legal/privacy')
  if (isMobile) {
    await expect(page.getByRole('navigation', { name: 'Legal pages' })).toBeHidden()
    const toggle = page.locator('[data-tid="legal-toc-toggle"]')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('link', { name: '2. What we collect' })).toBeVisible()
  } else {
    const nav = page.getByRole('navigation', { name: 'Legal pages' })
    await expect(nav.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('aria-current', 'page')
    await nav.getByRole('link', { name: 'Terms of service' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of service', exact: true })).toBeVisible()
  }
})

test('public documents offer the Account switcher, sign-in and the sign-up return on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/legal/terms?from=signup')
  const bar = page.getByRole('banner')
  const selector = bar.getByRole('button', { name: 'Muon3D Account: switch product' })
  const signIn = bar.getByRole('button', { name: 'Sign in', exact: true })
  await expect(selector).toBeVisible()
  await expect(signIn).toBeVisible()
  await expect(bar.getByRole('button', { name: /Back to sign up/ })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await bar.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await selector.click()
  await expect(bar.getByRole('menuitem')).toHaveCount(6)
  await page.keyboard.press('Escape')
  await signIn.click()
  await expect(page).toHaveURL(/\/signin$/)
})
