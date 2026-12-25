import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import { isUtility, namesUsed, onlyUsedUtilities, selectorUsed } from '../../../vite.config.utility-css'

const SRC = path.resolve(__dirname, '../..')

describe('Vuetify\'s spacing and colour classes in a build (KAN-13770)', () => {
  it('knows the two families it may drop, and nothing else', () => {
    for (const name of ['ma-0', 'mx-auto', 'pa-sm-4', 'mt-n3', 'me-xl-n12', 'grey', 'grey--text', 'text--darken-3', 'lighten-2', 'deep-purple']) expect(isUtility(name), name).toBe(true)
    for (const name of ['text-center', 'd-flex', 'd-sm-none', 'rounded-lg', 'offset-2', 'elevation-4', 'primary', 'error--text', 'black', 'white--text', 'v-btn', 'm3-dialog', 'pa-custom']) expect(isUtility(name), name).toBe(false)
  })

  it('keeps what the source names, drops the rest, and leaves everything else alone', () => {
    const css = `.v-application .pa-2{padding:8px}.v-application .pa-3,.v-application .pa-2{x:y}.v-application .red.lighten-1{color:red}
      @media (min-width:600px){.v-application .pa-xl-12{padding:48px}}.v-application .grey--text.text--darken-3{color:#424242}.my-own .d-flex{display:flex}`
    const used = new Set(['pa-2', 'grey--text', 'text--darken-3', 'red'])
    const root = postcss.parse(css)
    root.walkRules(rule => { if (!rule.selectors.some(s => selectorUsed(s, used))) rule.remove() })
    expect(root.toString()).toContain('.pa-2{padding:8px}')
    expect(root.toString()).toContain('darken-3')
    expect(root.toString()).toContain('.d-flex')
    expect(root.toString()).not.toContain('lighten-1')
    expect(root.toString()).not.toContain('pa-xl-12')
  })

  it('finds the names of this source', async () => {
    const used = namesUsed([SRC])
    expect(used.has('pa-2')).toBe(true)
    expect(used.has('mx-xl-n12')).toBe(false)
    const out = await postcss([onlyUsedUtilities([SRC])]).process('.v-application .pa-2{a:b}@media print{.v-application .mx-xl-n12{a:b}}', { from: undefined })
    expect(out.css).toBe('.v-application .pa-2{a:b}')
  })

  it('no spacing or shade class is put together at run time: a build could not know its name', () => {
    const found: string[] = []
    const look = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const at = path.join(dir, entry.name)
        if (entry.isDirectory()) { if (entry.name !== '__tests__') look(at) } else if (/\.(?:vue|ts|js)$/.test(entry.name)) {
          for (const line of readFileSync(at, 'utf8').split('\n')) {
            // `data-tid`, `key` and `id` may read like a class name; nothing styles by them.
            if (/^\s*:?(?:data-tid|key|id)=/.test(line)) continue
            if (/(?:^|[`'" ])[mp][axytrblse](?:-(?:sm|md|lg|xl))?-(?:n)?(?:\$\{|['"]\s*\+)/.test(line) || /(?:lighten|darken|accent)-(?:\$\{|['"]\s*\+)/.test(line)) found.push(`${path.relative(SRC, at)}: ${line.trim()}`)
          }
        }
      }
    }
    look(SRC)
    expect(found).toEqual([])
  })
})
