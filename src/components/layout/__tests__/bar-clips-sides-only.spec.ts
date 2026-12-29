import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * KAN-14822. Safari 27 cuts at the bottom too where only the sides are clipped (overflow-x: clip beside a visible overflow-y).
 * Chrome, Firefox and Playwright's WebKit don't, so no browser test sees it: a menu that hangs out of the bar was open and not
 * drawn. Seen in Safari 27.3 itself.
 */
describe('the header bar', () => {
  const bar = readFileSync('src/components/layout/AppBar.vue', 'utf8').replace(/\/\/.*$/gm, '')

  it('cuts at its sides without overflow: clip, so Safari draws the menus that hang out of it', () => {
    expect(bar).not.toMatch(/overflow(-[xy])?:\s*clip/)
    expect(bar).toMatch(/\.v-toolbar__content\)\s*\{\s*clip-path: inset\(-100vh 0\);/)
  })

  it('never widens the page by what does not fit', () => {
    expect(bar).toMatch(/\.app-header\s*\{\s*contain: layout;/)
    expect(bar).toMatch(/\.app-header\s*\{\s*max-width: 100vw;/)
  })
})
