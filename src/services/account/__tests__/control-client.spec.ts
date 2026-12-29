import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { accountApi } from '../api'
import * as plan from '../plan-export'

it('keeps only account requests with a Control caller or a tested client contract', () => {
  const src = join(__dirname, '../../..')
  const called = new Set<string>()
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!/\.(ts|vue|js)$/.test(file) || /^accounts[/\\]/.test(file)) continue
    const source = readFileSync(join(src, file), 'utf8')
    for (const match of source.matchAll(/\baccountApi\.(\w+)\b/g)) called.add(match[1])
  }
  expect(Object.keys(accountApi).filter(name => !called.has(name))).toEqual([])
})

it('keeps the plan summary and export status without the retired request form', () => {
  expect(plan.planView({ plan: { name: '' } }).credits).toBeNull()
  expect(plan.exportStatusText({ status: 'ready' })).toBe('Ready')
  for (const key of ['EXPORT_PARTS', 'exportIsOpen', 'exportsFrom']) expect(plan).not.toHaveProperty(key)
})
