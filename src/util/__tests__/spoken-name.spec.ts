import { describe, expect, it } from 'vitest'
import { spokenName } from '../printer-name'
import { noWayHereLine, stillTryingLine, weakLine } from '@/services/muon-cloud/ways-in'
import { directFailure } from '@/services/muon-cloud/direct-address'

describe('a printer is called by its friendly name', () => {
  it.each([
    ['muon-m1-maple-e5ca', 'Maple'],
    ['muon-m1-maple-e5ca.local', 'Maple'],
    ['muon-maple-e5ca', 'Maple'],
    ['maple-e5ca', 'Maple'],
    ['Maple · E5CA', 'Maple'],
    ['Workshop printer', 'Workshop printer']
  ])('%s is said as %s', (raw, said) => {
    expect(spokenName(raw)).toBe(said)
  })

  it('in every line that says why it would not open', () => {
    const name = 'muon-m1-maple-e5ca'
    const lines = [weakLine(name), stillTryingLine(name), noWayHereLine(name), directFailure(name, { why: 'blocked' }, null)!.line]
    for (const line of lines) {
      expect(line).toContain('Maple')
      expect(line).not.toContain('muon-m1')
    }
  })
})
