import type { Locator, Page } from '@playwright/test'
import { test as base } from '../fixtures'

export { expect, ready } from '../fixtures'

interface ReviewWindow extends Window {
  recordSetup: (screen: string) => Promise<void>
  captureSetup?: () => Promise<void>
}

// Screenshots are optional. Never make an action or teardown wait on a capture.
export async function capture (page: Page) {
  if (process.env.SHOTS_DIR) {
    page.evaluate(() => { (window as unknown as ReviewWindow).captureSetup?.().catch(() => {}) }).catch(() => {})
  }
}

export async function clickStep (page: Page, id: string, within: Page | Locator = page) {
  const target = within.getByTestId(id)
  await capture(page)
  await target.click()
}

// Both projects use their normal viewports. Also catch transitions the
// printer advances by itself, such as joining and applying a region.
export const test = base.extend<{ screens: void }>({
  screens: [async ({ page }, use, info) => {
    const dir = process.env.SHOTS_DIR
    if (!dir) return use()
    const { width, height } = page.viewportSize()!
    const prefix = `${dir}/${info.file.split('/').pop()!.split('.')[0]}-${info.line}-${info.testId.slice(-6)}-${width}x${height}`
    let count = 0
    let busy = false
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.exposeFunction('recordSetup', async (screen: string) => {
      if (busy || page.isClosed()) return
      busy = true
      const index = String(++count).padStart(3, '0')
      const path = `${prefix}-${index}-${screen.replace(/[^a-z0-9_-]/gi, '-')}.png`
      try {
        await page.screenshot({ path, scale: 'css', timeout: 1500 })
      } catch { /* The page may already have moved on. */ } finally { busy = false }
    })
    await page.addInitScript(({ width, height }) => {
      if (window !== window.top) return
      const review = window as unknown as ReviewWindow
      let last = ''
      let writing = Promise.resolve()
      const current = () => document.querySelector<HTMLElement>('.ble-setup .setup-frame') ?? document.querySelector<HTMLElement>('.setup-frame')
      const picture = () => current()?.querySelector<HTMLImageElement>('.setup-stage img.destination')
      const record = () => {
        if (innerWidth !== width || innerHeight !== height || document.querySelector('#muon-loader')) return writing
        const frame = current()
        const line = document.querySelector('[data-tid="setup-line"]')
        if (!frame && !line) { last = ''; return writing }
        const screen = frame
          ? [
              frame.dataset.screen || frame.dataset.tid,
              !picture() && 'loading',
              document.querySelector('[data-tid="setup-reconnecting"], .muon-setup__status') && 'reconnecting',
              document.querySelector('[data-tid="plain-send"]') && 'confirm',
              frame.querySelector('[data-tid="wifi-skip-confirm"]') && 'skip',
              frame.querySelector('[role=alert], .v-messages.error--text') && 'error',
              frame.querySelector('[data-tid="wifi-scan"]:enabled') && 'list',
              frame.querySelector('[data-tid="setup-press-late"], [data-tid="link-late"], [data-tid="setup-connecting-again"]') && 'late',
              frame.querySelector('[data-tid="setup-gate-again"]:enabled') && 'retry',
              document.querySelector('[data-tid="stop-notice"]') && 'notice',
              document.querySelector('[data-tid="setup-moving"]') && 'moving'
            ].filter(Boolean).join('-')
          : 'setup-line'
        if (last !== screen) {
          last = screen
          writing = review.recordSetup(screen)
        }
        return writing
      }
      review.captureSetup = async () => {
        const still = picture()
        await still?.decode().catch(() => {})
        await record()
      }
      const observe = () => {
        const image = picture()
        if (!image || image.complete) record().catch(() => {})
      }
      document.addEventListener('load', observe, true)
      new MutationObserver(observe).observe(document, { attributes: true, childList: true, subtree: true })
    }, { width, height })
    await use()
  }, { auto: true }]
})
