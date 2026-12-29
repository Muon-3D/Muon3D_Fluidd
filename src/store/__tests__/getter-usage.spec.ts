import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getters as charts } from '../charts/getters'
import { getters as spoolman } from '../spoolman/getters'
import { getters as version } from '../version/getters'

// Vuex registers these on every start. Look for namespaced lookups and
// references inside the module. Test doubles are not consumers.
const src = join(__dirname, '../..')
const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .map(file => file.replace(/\\/g, '/'))
  .filter(file => /\.(ts|vue|js)$/.test(file) && !/(__tests__|\.spec\.|^accounts\/|\/vendor\/)/.test(file))
  .map(file => ({ file, text: readFileSync(join(src, file), 'utf8') }))
const lookups = new Set(files.flatMap(({ text }) => text.match(/\b\w+\/\w+\b/g) ?? []))

it.each(Object.entries({ charts, spoolman, version }))('%s registers only getters with callers', (name, getters) => {
  const local = files.filter(({ file }) => file.startsWith(`store/${name}/`)).map(({ text }) => text).join('\n')
  const inside = new Set([...local.matchAll(/\bgetters(?:\.|\[['"])(\w+)/g)].map(match => match[1]))
  const unused = Object.keys(getters).filter(key => !lookups.has(`${name}/${key}`) && !inside.has(key))
  expect(unused).toEqual([])
})
