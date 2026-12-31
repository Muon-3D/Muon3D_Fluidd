import { existsSync, readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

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
    const fields = document.querySelectorAll('input, textarea, select, [contenteditable]:not([contenteditable=false])')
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
