/** @vitest-environment node */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it.each([
  { sheet: 'account', pattern: /\bacct-[\w-]+/g },
  { sheet: 'library', pattern: /\blib-[\w-]+/g }
])('ships only the $sheet classes used by views and components in Control', ({ sheet, pattern }) => {
  const root = join(__dirname, '../..')
  const tokens = (file: string) => readFileSync(file, 'utf8').match(pattern) ?? []
  const classes = new Set(tokens(join(root, `scss/muon3d-${sheet}.scss`)))
  for (const dir of ['views', 'components']) {
    const folder = join(root, dir)
    for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.vue')) continue
      for (const token of tokens(join(folder, file))) classes.delete(token)
    }
  }
  expect([...classes]).toEqual([])
})
