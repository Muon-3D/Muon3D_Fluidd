import { existsSync, readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { stopOnTop } from './stop-press'

// Check the production entry styles when built. Vite also compiles the sheets in the dev-only test job.
const entry = 'dist/index.html'
const built = existsSync(entry)
  ? [...readFileSync(entry, 'utf8').matchAll(/href="\/?(assets\/[^"]+\.css)"/g)].map(m => readFileSync('dist/' + m[1], 'utf8'))
  : null

async function checkFields (page: Page) {
  const failures = await page.evaluate(css => {
    const sheets = css
      ? css.map(text => {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(text)
        return sheet
      })
      : Array.from(document.styleSheets)
    const rules = sheets.flatMap(sheet => Array.from(sheet.cssRules))
      .filter((rule): rule is CSSSupportsRule => rule instanceof CSSSupportsRule && /-webkit-touch-callout:\s*none/.test(rule.conditionText))
      .flatMap(group => Array.from(group.cssRules))
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && !!rule.style.fontSize)
    if (rules.length !== 1) throw new Error('Expected one field size rule in the entry styles')
    // Apply the actual declarations, including their specificity and priority, without the WebKit condition.
    const style = document.createElement('style')
    style.textContent = rules[0].cssText
    document.head.prepend(style)
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;left:-2000px;font-size:11px'
    probe.innerHTML = '<input><select></select><div contenteditable></div><div class="monaco-editor"><textarea class="inputarea" style="font-size:12px"></textarea></div>'
    document.body.append(probe)
    const fields = document.querySelectorAll('input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=hidden]), textarea, select, [contenteditable]:not([contenteditable=false])')
    const bad = Array.from(fields).filter(el => !el.matches(rules[0].selectorText) || parseFloat(getComputedStyle(el).fontSize) < 16)
      .map(el => el.outerHTML.slice(0, 140))
    probe.remove()
    style.remove()
    return bad
  }, built)
  expect(failures).toEqual([])
}

test('All printers and printer pages keep editable text at least 16 px on iOS', async ({ page, open }) => {
  test.setTimeout(180_000)
  await usePrinter(page, PRESETS.idleHomed(), { database: true })
  await page.route('**/server/aux/wifi/saved**', route => route.fulfill({ json: [] }))
  await page.goto('/')
  await ready(page)
  await checkFields(page)
  for (const [path, tid] of [['/', 'overview-page'], ['/console', 'console-input'], ['/control', 'control-page'],
    ['/system', 'system-page'], ['/configure', 'files-page'], ['/wifi', 'wifi-page']]) {
    await open(path)
    await expect(page.getByTestId(tid)).toBeVisible()
    await checkFields(page)
    if (path === '/') {
      await page.getByTestId('edit-open').click()
      await page.getByTestId('widget-sheet-open').click()
      await expect(page.getByTestId('widget-search')).toBeVisible()
      await checkFields(page)
    }
  }
  await page.getByTestId('wifi-networks').locator('[data-ssid="Office"]').getByRole('button', { name: 'Connect' }).click()
  await page.getByTestId('wifi-proceed').click()
  await expect(page.getByRole('dialog').locator('input[type=password]')).toBeVisible()
  await checkFields(page)
})

/** Every rule of the page that only iOS takes, applied as iOS would: in its own place among the others. */
async function layOutAsOnIos (page: Page) {
  const n = await page.evaluate(() => {
    let n = 0
    for (const sheet of Array.from(document.styleSheets)) {
      for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
        const rule = sheet.cssRules[i]
        if (!(rule instanceof CSSSupportsRule) || !/-webkit-touch-callout:\s*none/.test(rule.conditionText)) continue
        const inner = Array.from(rule.cssRules, r => r.cssText)
        sheet.deleteRule(i)
        inner.reverse().forEach(text => sheet.insertRule(text, i))
        n++
      }
    }
    return n
  })
  expect(n).toBeGreaterThan(1)
}

for (const [width, height] of [[320, 640], [332, 700], [360, 640], [390, 844], [430, 932], [844, 390]]) {
  test(`a position is whole while it is typed, and the stop stays, at ${width} x ${height} on iOS`, async ({ page, open }) => {
    test.setTimeout(45_000)
    await page.setViewportSize({ width, height })
    await usePrinter(page, PRESETS.idleHomed(), { database: true })
    await open('/')
    await layOutAsOnIos(page)
    for (const [axis, value] of [['x', '-12.55'], ['y', '123.45'], ['z', '123.45']]) {
      await page.locator(`[data-tid="axis-edit-${axis}"]`).first().click()
      const field = page.locator(`[data-tid="axis-input-${axis}"]`)
      await field.fill(value)
      const size = await field.evaluate((el: HTMLInputElement) => ({ font: parseFloat(getComputedStyle(el).fontSize), text: el.scrollWidth, box: el.clientWidth }))
      expect(size.font).toBeGreaterThanOrEqual(16)
      expect(size.text, `${axis} ${value}`).toBeLessThanOrEqual(size.box)
      expect(await stopOnTop(page)).toBe(true)
      await field.press('Escape')
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

for (const width of [320, 360, 375, 390]) {
  test(`the heater row keeps its buttons free at ${width} px on iOS`, async ({ page, open }) => {
    test.setTimeout(45_000)
    await page.setViewportSize({ width, height: 740 })
    await usePrinter(page, PRESETS.idleHomed(), { database: true })
    await open('/control')
    await layOutAsOnIos(page)
    const rows = page.locator('.heat__stepper')
    await expect(rows.first()).toBeVisible()
    for (const row of await rows.all()) {
      await row.scrollIntoViewIfNeeded()
      const gaps = await row.evaluate(el => {
        el.querySelector('.heat__now')!.textContent = '220.0°'
        const reading = el.querySelector('.heat__now')!.getBoundingClientRect()
        const graph = el.querySelector('.spark')!.getBoundingClientRect()
        const [minus, plus] = Array.from(el.querySelectorAll('.heat__step'), b => b.getBoundingClientRect())
        return {
          // Both buttons on the screen: a row that doesn't fit pushes the last one off its edge.
          screen: window.innerWidth - plus.right,
          reading: minus.left - reading.right,
          graph: minus.left - graph.right,
          minus: minus.width,
          plus: plus.width,
          card: el.getBoundingClientRect().right - plus.right
        }
      })
      expect.soft(gaps.screen).toBeGreaterThanOrEqual(0)
      expect.soft(gaps.reading).toBeGreaterThanOrEqual(0)
      expect.soft(gaps.graph).toBeGreaterThanOrEqual(0)
      expect.soft(gaps.minus).toBeGreaterThanOrEqual(31.5)
      expect.soft(gaps.plus).toBeGreaterThanOrEqual(31.5)
      expect.soft(gaps.card).toBeGreaterThanOrEqual(0)
    }
  })
}
