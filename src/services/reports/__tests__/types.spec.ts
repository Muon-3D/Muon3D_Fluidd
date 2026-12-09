import { describe, expect, it } from 'vitest'

import { recoveryReport } from '../signature'
import { accountLine, errorRowLabel, isRecovery } from '../types'

describe('sheet wording', () => {
  it('says who it is sent as, and "your account" when signed in without a name or email', () => {
    expect(accountLine(false, 'Jack')).toBeNull()
    expect(accountLine(true, 'Jack')).toBe('Sending as Jack, so support can reply.')
    expect(accountLine(true, '')).toBe('Sending as your account, so support can reply.')
    expect(accountLine(true, '   ')).toBe('Sending as your account, so support can reply.')
    expect(accountLine(true, null)).toBe('Sending as your account, so support can reply.')
  })

  it('labels a recovery payload "Error message", the others "Error details"', () => {
    expect(isRecovery({ area: 'Recovery' })).toBe(true)
    expect(errorRowLabel({ area: 'Recovery' })).toBe('Error message')
    expect(errorRowLabel({ area: 'PrintPreview' })).toBe('Error details')
    expect(errorRowLabel({})).toBe('Error details')
  })

  it('a recovery error text carries no G-code path or file name', () => {
    const { error } = recoveryReport('klippy_error', 'Unable to open /home/pi/printer_data/gcodes/secret_part.gcode for read')
    expect(error).not.toMatch(/secret_part|printer_data/)
    expect(error).toContain('Unable to open')
  })
})
