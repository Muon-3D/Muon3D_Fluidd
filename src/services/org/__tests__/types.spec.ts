/** @vitest-environment node */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, expectTypeOf, it } from 'vitest'
import type { MeOrgMembership, PrinterAccessNetwork, PrinterOrgFields } from '../types'

it('keeps the membership, printer and access contracts used by Control', () => {
  expectTypeOf<MeOrgMembership['policy_due']>().toEqualTypeOf<{ kind: '2fa' | 'passkey', due_at: string } | null>()
  expectTypeOf<PrinterAccessNetwork['network_allowed']>().toEqualTypeOf<false | undefined>()
  expectTypeOf<PrinterOrgFields['via']>().toEqualTypeOf<'linked' | 'share' | 'org'>()
  const source = readFileSync(join(__dirname, '../types.ts'), 'utf8')
  const definitions = [...source.matchAll(/^export (?:interface|type) (\w+)/gm)].map(match => match[1])
  expect(definitions.sort()).toEqual(['MeOrgMembership', 'PrinterAccessNetwork', 'PrinterOrgFields'])
})
