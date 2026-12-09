import { describe, expect, it } from 'vitest'
import { shareStepFor, signedInAsText } from '../flow'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

const entry = (over: Record<string, unknown> = {}) => ({ key: 'cloud:p1', section: 'cloud', name: 'Workshop M1', cloud: { id: 'p1', name: 'Workshop M1' }, ...over }) as unknown as DirectoryEntry

describe('shareStepFor (frame 2.7)', () => {
  it('asks a signed-out person to sign in', () => {
    expect(shareStepFor(entry(), false)).toEqual({ kind: 'account-needed', name: 'Workshop M1' })
  })
  it('opens the drawer for the account that linked the printer, with manage', () => {
    expect(shareStepFor(entry(), true)).toEqual({ kind: 'sheet', printerId: 'p1', name: 'Workshop M1', canManage: true })
  })
  it('opens it read-only for a printer shared with the account', () => {
    const e = entry({ cloud: { id: 'p1', name: 'Workshop M1', shared: true, role: 'operator' } })
    expect(shareStepFor(e, true)).toMatchObject({ kind: 'sheet', canManage: false })
  })
  it('opens it read-only for a viewer role', () => {
    expect(shareStepFor(entry({ cloud: { id: 'p1', name: 'x', role: 'viewer' } }), true)).toMatchObject({ canManage: false })
  })
  it('says the printer is not on the account when it is only on this network', () => {
    expect(shareStepFor(entry({ cloud: undefined, section: 'local' }), true)).toEqual({ kind: 'not-on-account', name: 'Workshop M1' })
  })
  it('names who signed in', () => {
    expect(signedInAsText({ name: 'Jack E', email: 'j@example.com' })).toBe('Signed in as Jack E')
    expect(signedInAsText({ name: '', email: 'j@example.com' })).toBe('Signed in as j@example.com')
  })
})
