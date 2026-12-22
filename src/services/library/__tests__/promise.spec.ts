import { createHash } from 'crypto'
import { describe, expect, it } from 'vitest'
import { PROFILE_PROMISE_VERSION } from '../profile-promise'
import { libraryPromise } from '../promise'

/**
 * Every consent text Control has shipped, by the SHA-256 of its lines. The live
 * service may ask for any of them (KAN-12605). Never remove or edit a row: when
 * the text changes, keep the old one in its own file and add a row.
 */
const SHIPPED: Record<string, string> = {
  '2026-09-26': 'f771b1390ba70b2613c2baf2663db5eadc4289737cdf80384caafb62a71db617',
  '2026-10-13': 'dc5a5d12e7149080871d909f94f5961bab1e7df61c1fc24015b0b3dd95b0ae5d',
  '2026-12-10': 'ff07a5e361dd567b7edc20f3d7d3d04131fc7eee3bdaf3eae8e9d666e6bdbac9'
}
const versions = Object.keys(SHIPPED)
const hash = (lines: readonly string[]) => createHash('sha256').update(lines.join('\n')).digest('hex')

describe('the consent texts Control can show', () => {
  it.each(versions)('still has the text of %s, word for word', version => {
    const promise = libraryPromise(version)
    expect(promise?.version).toBe(version)
    expect(hash(promise?.lines ?? [])).toBe(SHIPPED[version])
    expect(promise?.summary).toContain(promise?.lines.join(' '))
  })

  it('has a row above for the text it was built with', () => {
    expect(versions).toContain(PROFILE_PROMISE_VERSION)
  })

  it.each(['', '2026-10-14', '2099-01-01', 'toString', '__proto__'])('shows nothing for an unknown version (%j)', version => {
    expect(libraryPromise(version)).toBeNull()
  })
})
