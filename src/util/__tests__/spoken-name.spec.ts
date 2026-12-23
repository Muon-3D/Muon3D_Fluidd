import { describe, expect, it } from 'vitest'
import { distinctName, spokenName } from '../printer-name'
import { mismatchLine } from '@/services/muon-cloud/identity-check'
import { noWayHereLine, stillTryingLine, weakLine } from '@/services/muon-cloud/ways-in'
import { directFailure } from '@/services/muon-cloud/direct-address'

describe('a printer is called by its friendly name', () => {
  it.each([
    ['muon-m1-maple-e5ca', 'Maple'],
    ['muon-m1-maple-e5ca.local', 'Maple'],
    ['muon-maple-e5ca', 'Maple'],
    ['maple-e5ca', 'Maple'],
    ['Maple · E5CA', 'Maple'],
    ['Workshop printer', 'Workshop printer'],
    ['voron-2401', 'voron-2401'],
    ['bench-0001', 'bench-0001'],
    ['muon-m1-walnut-8987', 'Walnut'],
    ['walnut-8987.local', 'Walnut']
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

// An old and a new Maple: the lines that tell two printers apart keep the four characters.
describe('two printers of one name', () => {
  it('are told apart where one of them answered for the other', () => {
    expect(mismatchLine('muon-m1-maple-e5ca', 'muon-m1-maple-0b21')).toContain('Maple · 0B21 answered instead of Maple · E5CA.')
    expect(mismatchLine('Maple · E5CA', 'Maple · E5CA')).toContain('Another printer also called Maple answered')
    expect(mismatchLine('muon-m1-maple-e5ca', 'muon-m1-newt-0b21')).toContain('Newt answered instead of Maple.')
  })

  it('keep their characters where one is picked or removed, typed names that end in digits too', () => {
    expect(distinctName('muon-m1-maple-e5ca')).toBe('Maple · E5CA')
    expect(distinctName('bambu-0001')).not.toBe(distinctName('bambu-0002'))
    expect(distinctName('Workshop printer')).toBe('Workshop printer')
  })
})
