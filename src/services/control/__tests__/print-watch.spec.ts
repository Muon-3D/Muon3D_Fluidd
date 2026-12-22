import { describe, expect, it } from 'vitest'
import { findWatchTarget, readWatchLibrary, readWatchPrinter, watchControlPath, watchEntryPath } from '../print-watch'

const item = 'a73911ac-5e89-4e9c-9090-17edb2b8ef1d'
const printer = 'a'.repeat(64)

describe('View in Control', () => {
  it('pins the chosen printer, owner item and version without including a filename or credential', () => {
    expect(watchEntryPath(printer, { item, version: 2 })).toBe(`/print/watch?printer=${printer}&library=${item}&version=2`)
    expect(watchControlPath('walnut-1234', { item, version: 2 })).toBe(`/walnut-1234/control?watch=1&library=${item}&version=2`)
    expect(readWatchLibrary({ library: item, version: '2' })).toEqual({ item, version: 2 })
    expect(watchControlPath('walnut-1234')).toBe('/walnut-1234/control?watch=1')
  })

  it('rejects malformed identifiers, redirects and duplicated or invalid versions', () => {
    expect(readWatchPrinter([printer, printer])).toBeNull()
    expect(watchEntryPath('https://other.test')).toBeNull()
    expect(watchControlPath('../print')).toBeNull()
    for (const version of [0, '0', '-1', '2.5', ['1', '2'], '9007199254740993']) {
      expect(readWatchLibrary({ library: item, version })).toBeNull()
    }
  })

  it('carries the uploaded source item through the same route without a version', () => {
    expect(readWatchLibrary({ library: item })).toEqual({ item })
    expect(watchEntryPath(printer, { item })).toBe(`/print/watch?printer=${printer}&library=${item}`)
    expect(watchControlPath('walnut-1234', { item })).toBe(`/walnut-1234/control?watch=1&library=${item}`)
    expect(readWatchLibrary({ library: item, version: null })).toBeNull()
  })

  it('resolves only an exact account or local printer ID', () => {
    const local = { kind: 'local', slug: 'walnut-1234', instance: { endpointId: printer } } as const
    const remote = { kind: 'cloud', slug: 'walnut-5678', printerId: printer } as const
    expect(findWatchTarget(printer, [local])).toBe(local)
    expect(findWatchTarget(printer, [local, remote])).toBe(remote)
    expect(findWatchTarget('b'.repeat(64), [local, remote])).toBeUndefined()
  })
})
