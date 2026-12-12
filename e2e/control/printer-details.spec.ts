import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ signedIn: true, serviceWorkers: 'block' })

test('Details on an offline card shows that printer without opening a connection', async ({ page, account }) => {
  account.printers.push({ id: 'pine', name: 'Pine', model: 'M1', state: 'offline', online: false, last_seen: 1 })
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'More actions for Pine' }).click()
  await page.getByRole('menuitem', { name: 'Details', exact: true }).click()

  const details = page.getByRole('dialog', { name: 'Printer details' })
  await expect(details).toBeVisible()
  await expect(details).toContainText('Pine')
  await expect(details).toContainText('M1')
  await expect(details).toContainText('Offline')
  await expect(page).toHaveURL('/')
})

test('Details on Overview shows the current printer and closes back to Overview', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed())
  await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
  await open('/')
  const overview = page.getByTestId('overview-page')
  await expect(overview).toBeVisible()
  const button = overview.getByRole('button', { name: 'Details', exact: true })
  await expect(button).toBeVisible()
  await button.click()
  const details = page.getByRole('dialog', { name: 'Printer details' })
  await expect(details).toBeVisible()
  await expect(details).toContainText('Boxwood')
  await details.getByTestId('m3-dlg-close').click()
  await expect(details).toBeHidden()
  await expect(overview).toBeVisible()
})
