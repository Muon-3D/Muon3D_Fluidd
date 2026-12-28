/** @vitest-environment node */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postcss from 'postcss'
import { expect, it } from 'vitest'
import { onlyUsedUtilities } from '../../../vite.config.utility-css'

it('cuts unused responsive flex, float and type rules while keeping literals and dynamic grid classes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'responsive-css-'))
  try {
    writeFileSync(join(dir, 'sample.vue'), '<div class="text-lg-body-2 flex-md-column float-sm-right" />')
    const keep = ['text-lg-body-2', 'flex-md-column', 'float-sm-right', 'text-h2', 'text-md-start',
      'd-sm-flex', 'align-lg-center', 'order-xl-3', 'justify-sm-end', 'rounded-lg', 'flex-column']
    const unused = ['text-lg-body-1', 'text-sm-h2', 'float-sm-left', 'flex-md-row-reverse']
    const css = (names: string[]) => names.map(n => `.v-application .${n}{a:b}`).join('')
    const other = '.my-app .text-sm-h2{a:b}'
    const result = await postcss([onlyUsedUtilities([dir])])
      .process(css(keep) + '@media (min-width:600px){' + css(unused) + '}' + other, { from: undefined })
    expect(result.css).toBe(css(keep) + other)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

it('Control never constructs responsive flex, float or font names at runtime', () => {
  const src = join(__dirname, '../..')
  const dynamic = /(?:^|[\s'"`])(?:flex|float|text)-(?:sm-|md-|lg-|xl-)?(?:\$\{|['"]\s*\+)/
  const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(vue|ts|js)$/.test(file) && !file.includes('__tests__'))
    .filter(file => dynamic.test(readFileSync(join(src, file), 'utf8')))
  expect(found).toEqual([])
})
