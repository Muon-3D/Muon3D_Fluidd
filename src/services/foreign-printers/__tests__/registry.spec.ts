import { beforeEach, describe, expect, it } from 'vitest'
import { foreignRegistry, foreignSlug, mergeForeignRecords, noteForeignForgotten, setForeignRecords } from '../registry'
import type { ForeignPrinterRecord } from '../types'

const rec = (id: string, extra: Partial<ForeignPrinterRecord> = {}): ForeignPrinterRecord => ({
  id,
  kind: 'octoprint',
  name: id,
  host: '192.168.1.25',
  via: 'direct',
  formFactor: 'bed-slinger',
  credentialsRef: null,
  addedAt: 1,
  ...extra
})

beforeEach(() => {
  setForeignRecords([])
  foreignRegistry.loading = false
  foreignRegistry.unreadable = false
})

describe('foreignRegistry', () => {
  it('starts readable and empty until a read says otherwise', () => {
    expect(foreignRegistry.records).toEqual([])
    expect(foreignRegistry.loading).toBe(false)
    expect(foreignRegistry.unreadable).toBe(false)
  })

  it('setForeignRecords replaces the records rather than appending', () => {
    setForeignRecords([rec('a'), rec('b')])
    expect(foreignRegistry.records.map(record => record.id)).toEqual(['a', 'b'])
    setForeignRecords([rec('c')])
    expect(foreignRegistry.records.map(record => record.id)).toEqual(['c'])
    setForeignRecords([])
    expect(foreignRegistry.records).toEqual([])
  })

  it('mergeForeignRecords adds only records whose id is not already present', () => {
    setForeignRecords([rec('kept', { name: 'Existing name' })])
    mergeForeignRecords([rec('kept', { name: 'Late name' }), rec('late')])
    expect(foreignRegistry.records.map(record => record.id)).toEqual(['kept', 'late'])
    expect(foreignRegistry.records[0].name).toBe('Existing name')
  })

  it('mergeForeignRecords is a no-op for an empty late read', () => {
    setForeignRecords([rec('a')])
    mergeForeignRecords([])
    expect(foreignRegistry.records.map(record => record.id)).toEqual(['a'])
  })

  it('a forgotten record stays gone when a late read merges it back in', () => {
    noteForeignForgotten('forgotten-registry-spec')
    mergeForeignRecords([rec('forgotten-registry-spec'), rec('survivor-registry-spec')])
    expect(foreignRegistry.records.map(record => record.id)).toEqual(['survivor-registry-spec'])
  })
})

describe('foreignSlug', () => {
  it('builds a slug-shaped route from the printer name', () => {
    const slug = foreignSlug(rec('a', { name: 'Workshop Printer' }))
    expect(slug).toMatch(/^workshop-printer-[a-z0-9]{4}$/)
  })

  it('is stable for the same name and address', () => {
    const record = rec('a', { name: 'Workshop Printer' })
    expect(foreignSlug(record)).toBe(foreignSlug(record))
  })

  it('prefixes a name that would shadow a Moonraker route', () => {
    expect(foreignSlug(rec('a', { name: 'Printer Setup' }))).toMatch(/^p-printer-setup-[a-z0-9]{4}$/)
  })

  it('falls back to the host words when the name has none', () => {
    expect(foreignSlug(rec('a', { name: '' }))).toMatch(/^[a-z0-9-]+-[a-z0-9]{4}$/)
  })
})
