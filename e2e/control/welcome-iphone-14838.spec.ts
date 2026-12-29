/**
 * KAN-14838: on the empty Printers welcome page in iPhone Safari, `.welcome__bt-note`
 * crossed the divider below it and the first row's title touched the top edge of the card.
 * Checks at 320, 402 and 1280 px, at 100% and 150% text, that every row's text lies
 * inside its own row and no row crosses a divider.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'

const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

async function openEmptyWelcome (page: Page) {
  await page.addInitScript(ua => {
    Object.defineProperty(navigator, 'userAgent', { get: () => ua })
  }, IPHONE_SAFARI_UA)
  await page.route('**/config.json', route => route.fulfill({
    json: { blacklist: ['localhost', '127.0.0.1'], endpoints: [], hosted: false, themePresets: [] }
  }))
  await page.goto('/')
  await ready(page)
  await expect(page.getByTestId('printers-welcome')).toBeVisible()
  await expect(page.getByTestId('bluetooth-unavailable')).toBeVisible()
}

async function setTextScale (page: Page, scale: number) {
  await page.evaluate(factor => {
    const root = document.querySelector<HTMLElement>('[data-tid="printers-welcome"]')
    if (!root) return
    const elements = [root, ...root.querySelectorAll<HTMLElement>('*')]
    for (const el of elements) {
      if (!el.dataset.baseFontSize) el.dataset.baseFontSize = getComputedStyle(el).fontSize
      const base = parseFloat(el.dataset.baseFontSize)
      if (Number.isFinite(base) && base > 0) el.style.fontSize = `${base * factor}px`
    }
  }, scale)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

async function measureWays (page: Page) {
  return page.evaluate(() => {
    const card = document.querySelector<HTMLElement>('.welcome__ways')
    if (!card) throw new Error('missing .welcome__ways')
    const cardRect = card.getBoundingClientRect()
    const children = Array.from(card.children) as HTMLElement[]
    const rows = children.map(el => {
      const rect = el.getBoundingClientRect()
      const texts: Array<{ text: string, top: number, bottom: number, left: number, right: number }> = []
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        const raw = node.textContent ?? ''
        const trimmed = raw.trim()
        if (!trimmed) continue
        const start = raw.indexOf(trimmed)
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + trimmed.length)
        const r = range.getBoundingClientRect()
        if (r.width === 0 && r.height === 0) continue
        texts.push({ text: trimmed, top: r.top, bottom: r.bottom, left: r.left, right: r.right })
      }
      const style = getComputedStyle(el)
      return {
        className: el.className,
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        paddingTop: parseFloat(style.paddingTop),
        paddingBottom: parseFloat(style.paddingBottom),
        texts
      }
    })
    const firstTitle = card.querySelector<HTMLElement>('.row__title')?.getBoundingClientRect()
    return {
      card: { top: cardRect.top, bottom: cardRect.bottom, left: cardRect.left, right: cardRect.right },
      firstTitleTop: firstTitle?.top ?? null,
      rows
    }
  })
}

test('welcome rows contain their text and never cross a divider at 320, 402 and 1280 px (100% and 150% text)', async ({ page }) => {
  await openEmptyWelcome(page)

  for (const width of [320, 402, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    for (const scale of [1, 1.5]) {
      await setTextScale(page, scale)
      const { card, firstTitleTop, rows } = await measureWays(page)
      const label = `${width}px @ ${scale * 100}%`

      expect(rows.length, label).toBeGreaterThanOrEqual(4)
      expect(firstTitleTop, `${label}: first row title top`).not.toBeNull()
      expect(firstTitleTop! - card.top, `${label}: first row title clear of card top`).toBeGreaterThanOrEqual(8)

      const firstRow = rows[0]
      const noteRow = rows.find(r => r.className.includes('welcome__bt-note'))
      expect(noteRow, `${label}: bluetooth note row present`).toBeDefined()
      expect(noteRow!.paddingTop, `${label}: note top padding matches row`).toBe(firstRow.paddingTop)
      expect(noteRow!.paddingBottom, `${label}: note bottom padding matches row`).toBe(firstRow.paddingBottom)

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        const next = rows[i + 1]
        if (next) {
          expect(row.bottom, `${label}: row ${i} does not cross divider of row ${i + 1}`).toBeLessThanOrEqual(next.top + 0.5)
        }
        expect(row.texts.length, `${label}: row ${i} has measured text`).toBeGreaterThan(0)
        for (const t of row.texts) {
          expect(t.top, `${label}: "${t.text}" below row ${i} top`).toBeGreaterThanOrEqual(row.top - 0.5)
          expect(t.bottom, `${label}: "${t.text}" above row ${i} bottom`).toBeLessThanOrEqual(row.bottom + 0.5)
          expect(t.left, `${label}: "${t.text}" inside row ${i} left`).toBeGreaterThanOrEqual(row.left - 0.5)
          expect(t.right, `${label}: "${t.text}" inside row ${i} right`).toBeLessThanOrEqual(row.right + 0.5)
          if (next) {
            expect(t.bottom, `${label}: "${t.text}" above divider below row ${i}`).toBeLessThanOrEqual(next.top + 0.5)
          }
        }
      }
    }
  }
})
