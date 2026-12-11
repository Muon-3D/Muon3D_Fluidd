import { describe, expect, it } from 'vitest'
import { entryAt } from '../entry-at'

// KAN-9809: two printers saved at one address are two entries; the open one is the active one.
const at = (apiUrl: string, name: string, active = false) => ({ apiUrl, name, active })

describe('entryAt', () => {
  it('prefers the active entry over an earlier one at the same address', () => {
    const list = [at('http://192.168.137.5', 'Smew'), at('http://192.168.137.5', 'Newt', true)]
    expect(entryAt(list, 'http://192.168.137.5')?.name).toBe('Newt')
  })

  it('falls back to the first entry at the address, and ignores other addresses', () => {
    const list = [at('http://192.168.137.6', 'Other', true), at('http://192.168.137.5', 'Smew'), at('http://192.168.137.5', 'Newt')]
    expect(entryAt(list, 'http://192.168.137.5')?.name).toBe('Smew')
    expect(entryAt(list, 'http://192.168.137.9')).toBeUndefined()
    expect(entryAt(undefined, 'http://192.168.137.5')).toBeUndefined()
  })
})
