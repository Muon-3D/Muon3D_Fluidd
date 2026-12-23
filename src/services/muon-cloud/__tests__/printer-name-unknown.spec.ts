import { afterEach, describe, expect, it } from 'vitest'
import { cloudState, printerName } from '../state'

const PRINTER_ID = '3f9a61c2-77d4-4b1e-9a50-0c2f6e8d1b35'

afterEach(() => { cloudState.printers = [] })

describe('a printer\'s name in a sentence before it is known (KAN-2286)', () => {
  it('is "the printer", never the first characters of its id', () => {
    expect(printerName(PRINTER_ID)).toBe('the printer')
    expect(printerName(PRINTER_ID)).not.toContain(PRINTER_ID.slice(0, 8))
  })

  it('is "the printer" for a printer whose name is blank', () => {
    cloudState.printers = [{ id: PRINTER_ID, name: '' }] as never
    expect(printerName(PRINTER_ID)).toBe('the printer')
  })

  it('is the name once the account lists it', () => {
    cloudState.printers = [{ id: PRINTER_ID, name: 'Maple' }] as never
    expect(printerName(PRINTER_ID)).toBe('Maple')
  })
})
