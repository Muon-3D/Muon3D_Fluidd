import type { Page } from '@playwright/test'
import { PRESETS, usePrinter } from './printer'
import { expect, ready } from '../fixtures'

export async function appearance (page: Page) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await page.goto('/settings/appearance')
  await ready(page)
  return printer
}

export async function lostReply (page: Page, open: (path: string) => Promise<unknown>) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.dropOn['printer.emergency_stop'] = true
  await page.route('**/printer/emergency_stop*', route => route.abort())
  await open('/wifi')
  return printer
}

export async function changeNotice (page: Page, fields: Record<string, unknown>) {
  await page.evaluate(async fields => {
    const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
    Object.assign(stopState, fields)
  }, fields)
}

export async function showNotice (page: Page, fields: Record<string, unknown> = {}) {
  await changeNotice(page, { phase: 'failed', printerName: 'M1', why: 'unconfirmed', trying: false, ...fields })
  await expect(page.locator('.muon-shell[data-notice-room]')).toBeAttached()
  await expect(page.getByTestId('stop-try-again')).toBeVisible()
}

export const longest = (page: Page) => showNotice(page, {
  why: 'elsewhere',
  printerName: 'M'.repeat(40),
  otherPrinter: 'W'.repeat(40),
  socketOther: true,
  there: 'W'.repeat(40),
  alsoSent: ''
})

export async function enlarge (page: Page) {
  await page.addStyleTag({
    content: `
      html { font-size: 150% !important; }
      .stop-notice { font-size: 22.5px !important; }
      .stop-notice .cbtn, .menu-estop__title, .home-card-menu__label,
      .acct-menu__stop, .stop-menu__title, .command-bar__row { font-size: 21px !important; }
    `
  })
  await page.evaluate(async () => { await document.fonts.ready })
}
