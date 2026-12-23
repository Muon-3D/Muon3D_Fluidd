/**
 * axe for the e2e specs (WCAG 2.2 AA, SPEC 1.6 of the E05 plan). One helper so every Control spec asks the same
 * question: no serious or critical violation on the page as it is now, with its animations at their end. Minor and moderate findings are not asserted.
 *
 *   await expectNoA11yViolations(page)
 *   await expectNoA11yViolations(page, { include: '[data-tid="control-menu"]' })
 */
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

export interface A11yOptions {
  /** Only this part of the page (CSS selector). */
  include?: string;
  /** Parts of the page to leave out (CSS selectors). */
  exclude?: string[];
}

export const A11Y_TAGS = ['wcag2a', 'wcag2aa', 'wcag22aa']
const FAILING = ['serious', 'critical']

/**
 * Puts every fade and transition at its end, now and for what still appears. Half-faded text has a contrast that nobody
 * keeps looking at, and on a slow machine the audit met one now and then (KAN-13012, KAN-10538).
 */
async function settle (page: Page) {
  await page.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation-duration: 0s !important; animation-delay: 0s !important; }'
  })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

/** Fails when axe finds a serious or critical violation; the message lists each one with its elements. */
export async function expectNoA11yViolations (page: Page, options: A11yOptions = {}) {
  await settle(page)
  let builder = new AxeBuilder({ page }).withTags(A11Y_TAGS)
  if (options.include) builder = builder.include(options.include)
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector)
  const { violations } = await builder.analyze()
  const failing = violations.filter(v => FAILING.includes(String(v.impact)))
  const report = failing.map(v => {
    const nodes = v.nodes.map(n => `  ${n.target.join(' ')}\n    ${(n.failureSummary ?? '').split('\n').join('\n    ')}`)
    return [`${v.id} (${v.impact}) ${v.help}`, ...nodes].join('\n')
  })
  expect(failing, `axe found ${failing.length} serious or critical violation(s):\n${report.join('\n')}`).toEqual([])
}
