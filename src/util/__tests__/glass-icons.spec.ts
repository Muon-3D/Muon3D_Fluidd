import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import vuetify from '@/plugins/vuetify'
import { Icons } from '@/globals'
import { MoreIcons } from '@/icons/more'
import { glassIconNames, glassIcons } from '../glass-icons'
import { glassIconNodes } from '../glass-icon-nodes'

const SRC = path.resolve(__dirname, '../..')

/** Every icon a component draws by its `$name`, as `[name, file, whether the file brings the page-only icons]`. */
function iconsDrawn (): Array<[string, string, boolean]> {
  const drawn: Array<[string, string, boolean]> = []
  const look = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!['__tests__', 'accounts', 'dev', 'vendor'].includes(entry.name)) look(at)
      } else if (entry.name.endsWith('.vue')) {
        const text = readFileSync(at, 'utf8')
        // In quotes or alone between tags, in the template or the script. `$t`, `$route` and other members are no icons.
        for (const [, name] of text.matchAll(/(?:(?<=[a-z-]=")|['`>]\s*)\$([a-zA-Z][\w-]*)(?=\s*["'`<])/g)) {
          if (!/^(?:event|route|store|t|tc|el|refs|slots|attrs|listeners|confirm|vuetify)$/.test(name)) drawn.push([name, path.relative(SRC, at), text.includes("import '@/icons/more'")])
        }
      }
    }
  }
  look(SRC)
  return drawn
}

describe('the icons', () => {
  it('draws every line icon it names', () => {
    expect(Object.values(glassIconNames).filter(name => !(name in glassIconNodes))).toEqual([])
    expect(glassIcons.estop).toMatchObject({ props: { name: 'octagon-alert' } })
  })

  it('has one drawing for a name, never two (KAN-13770)', () => {
    expect(Object.keys(Icons).filter(name => name in glassIconNames)).toEqual([])
  })

  it('has every icon a component draws, in the main file or brought by that component', () => {
    // MoreIcons has added itself to Vuetify's table by now.
    const main = new Set(Object.keys(vuetify.framework.icons.values).filter(name => !(name in MoreIcons)))
    const drawn = iconsDrawn()
    expect(drawn.length).toBeGreaterThan(100)
    expect(drawn.filter(([name, , more]) => !main.has(name) && !(more && name in MoreIcons))).toEqual([])
  })
})
