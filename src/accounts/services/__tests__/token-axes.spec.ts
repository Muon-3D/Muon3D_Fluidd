import { describe, expect, it } from 'vitest'
import {
  canCreate,
  endsOn,
  expiryText,
  lastUsedText,
  needsSecondFactor,
  summaryText,
  tryItCommand,
  validName
} from '../token-axes'

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0)
const sec = (days: number) => Math.floor(NOW / 1000) + days * 86_400

describe('summaryText', () => {
  it.each([
    [{ apps: ['control'], permissions: ['printers:read'] }, 'Works in Muon3D Print · can read printers'],
    [{ apps: ['control', 'slicer'], permissions: ['printers:read', 'files:read'] }, 'Works in Muon3D Print and Slicer · can read printers and read files'],
    [{ apps: ['control', 'slicer', 'cli'], permissions: ['printers:read', 'printers:control', 'files:write'] }, 'Works in Muon3D Print, Slicer and CLI or script · can read printers, control printers and write files'],
    [{ apps: [], permissions: ['printers:read'] }, 'Works in no app yet · can read printers'],
    [{ apps: ['cli'], permissions: [] }, 'Works in CLI or script · can do nothing yet']
  ] as const)('%j reads %s', (choice, text) => {
    expect(summaryText({ apps: [...choice.apps], permissions: [...choice.permissions] } as never)).toBe(text)
  })
})

describe('making a token', () => {
  it('needs a name of 1 to 60 characters, an app and a permission', () => {
    expect(validName('')).toBe('Give the token a name.')
    expect(validName('   ')).toBe('Give the token a name.')
    expect(validName('x'.repeat(61))).toBe('Keep the name to 60 characters or fewer.')
    expect(validName('x'.repeat(60))).toBe('')
    expect(canCreate('ci', { apps: ['cli'], permissions: ['printers:read'] })).toBe(true)
    expect(canCreate('ci', { apps: [], permissions: ['printers:read'] })).toBe(false)
    expect(canCreate('ci', { apps: ['cli'], permissions: [] })).toBe(false)
    expect(canCreate('', { apps: ['cli'], permissions: ['printers:read'] })).toBe(false)
  })

  it('asks for a second factor only for the strong permissions', () => {
    expect(needsSecondFactor(['printers:read', 'files:read', 'library:read', 'account:read'])).toBe(false)
    for (const p of ['printers:control', 'files:write', 'library:publish']) expect(needsSecondFactor(['printers:read', p])).toBe(true)
  })

  it('says when it ends, and what to try', () => {
    expect(endsOn(90, NOW)).toBe('9 Mar 2027')
    expect(tryItCommand(['printers:read'])).toContain('/v1/printers')
    expect(tryItCommand(['account:read'])).toContain('/v1/me')
    expect(tryItCommand(['printers:read'])).toContain('Bearer $MUON_TOKEN')
  })
})

describe('the list', () => {
  it('words the end date, and flags one that is near or has none', () => {
    expect(expiryText({ expires_at: sec(20), status: 'active' }, NOW)).toEqual({ text: 'In 20 days', soon: false })
    expect(expiryText({ expires_at: sec(7), status: 'active' }, NOW)).toEqual({ text: 'In 7 days', soon: true })
    expect(expiryText({ expires_at: sec(1), status: 'active' }, NOW)).toEqual({ text: 'Tomorrow', soon: true })
    expect(expiryText({ expires_at: sec(0), status: 'active' }, NOW).text).toBe('Today')
    expect(expiryText({ expires_at: null, status: 'active' }, NOW)).toEqual({ text: 'No end date', soon: true })
    expect(expiryText({ expires_at: sec(-3), status: 'expired' }, NOW)).toEqual({ text: 'Expired', soon: false })
  })

  it('says never used for a token that has not been', () => {
    expect(lastUsedText({ expires_at: null, last_used_at: null }, NOW)).toBe('Never used')
  })
})

describe('custom expiry days', () => {
  it('takes whole days from 1 to the console\'s 365 and nothing else', async () => {
    const { customDays, customDaysError } = await import('../token-axes')
    expect(customDays('1')).toBe(1)
    expect(customDays(' 365 ')).toBe(365)
    for (const bad of ['', '0', '366', '-3', '1.5', '12a', '1000']) expect(customDays(bad)).toBeNull()
    expect(customDaysError('45')).toBe('')
    expect(customDaysError('0')).toContain('from 1 to 365')
  })
})
