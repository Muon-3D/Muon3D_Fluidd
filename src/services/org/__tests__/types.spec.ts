/** @vitest-environment node */
import ts from 'typescript'
import { join } from 'node:path'
import { expect, expectTypeOf, it } from 'vitest'
import type { MeOrgMembership, PrinterAccessNetwork, PrinterOrgFields } from '../types'

it('keeps the membership, printer and access contracts used by Control', () => {
  expectTypeOf<MeOrgMembership['policy_due']>().toEqualTypeOf<{ kind: '2fa' | 'passkey', due_at: string } | null>()
  expectTypeOf<PrinterAccessNetwork['network_allowed']>().toEqualTypeOf<false | undefined>()
  expectTypeOf<PrinterOrgFields['via']>().toEqualTypeOf<'linked' | 'share' | 'org'>()
  // These exports exist only at type-check time. Include re-exports and aliases.
  const file = join(__dirname, '../types.ts')
  const program = ts.createProgram([file], { noLib: true, types: [] })
  const checker = program.getTypeChecker()
  const module = checker.getSymbolAtLocation(program.getSourceFile(file)!)!
  const definitions = checker.getExportsOfModule(module).map(symbol => symbol.name)
  expect(definitions.sort()).toEqual(['MeOrgMembership', 'PrinterAccessNetwork', 'PrinterOrgFields'])
})
