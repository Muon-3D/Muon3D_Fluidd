import { describe, expect, it } from 'vitest'
import { isFluiddContent, toFluiddContent } from '../fluidd-content'

describe('toFluiddContent', () => {
  it('wraps data in Fluidd meta with the given type and the build version', () => {
    const data = { setting: 1 }
    const content = toFluiddContent('settings-backup', data)

    expect(content.meta).toEqual({
      app: 'Fluidd',
      version: import.meta.env.VERSION,
      type: 'settings-backup'
    })
    expect(content.data).toBe(data)
  })

  it('keeps primitive and null data as the data', () => {
    expect(toFluiddContent('x', 42).data).toBe(42)
    expect(toFluiddContent('x', null).data).toBeNull()
    expect(toFluiddContent('x', 'text').data).toBe('text')
  })

  it('round-trips through isFluiddContent for the same type', () => {
    expect(isFluiddContent('settings-backup', toFluiddContent('settings-backup', { a: 1 }))).toBe(true)
    expect(isFluiddContent('other', toFluiddContent('settings-backup', { a: 1 }))).toBe(false)
  })
})

describe('isFluiddContent', () => {
  const valid = () => ({ meta: { app: 'Fluidd', version: '1.0.0', type: 'settings-backup' }, data: { a: 1 } })

  it('accepts a matching envelope, whatever the data value', () => {
    expect(isFluiddContent('settings-backup', valid())).toBe(true)
    expect(isFluiddContent('settings-backup', { ...valid(), data: null })).toBe(true)
    expect(isFluiddContent('settings-backup', { ...valid(), data: 0 })).toBe(true)
    expect(isFluiddContent('settings-backup', { ...valid(), data: undefined })).toBe(true)
  })

  it('tolerates extra fields and a missing version', () => {
    expect(isFluiddContent('settings-backup', { ...valid(), extra: true })).toBe(true)
    expect(isFluiddContent('settings-backup', { meta: { app: 'Fluidd', type: 'settings-backup' }, data: {} })).toBe(true)
  })

  it('rejects non-objects and nullish content', () => {
    expect(isFluiddContent('settings-backup', null)).toBe(false)
    expect(isFluiddContent('settings-backup', undefined)).toBe(false)
    expect(isFluiddContent('settings-backup', 'Fluidd')).toBe(false)
    expect(isFluiddContent('settings-backup', 42)).toBe(false)
    expect(isFluiddContent('settings-backup', [])).toBe(false)
  })

  it('rejects missing or malformed meta', () => {
    expect(isFluiddContent('settings-backup', { data: {} })).toBe(false)
    expect(isFluiddContent('settings-backup', { meta: null, data: {} })).toBe(false)
    expect(isFluiddContent('settings-backup', { meta: 'Fluidd', data: {} })).toBe(false)
    expect(isFluiddContent('settings-backup', { meta: { type: 'settings-backup' }, data: {} })).toBe(false)
    expect(isFluiddContent('settings-backup', { meta: { app: 'Fluidd' }, data: {} })).toBe(false)
  })

  it('rejects another app, a different type, and non-string meta fields', () => {
    expect(isFluiddContent('settings-backup', { meta: { app: 'Other', type: 'settings-backup' }, data: {} })).toBe(false)
    expect(isFluiddContent('settings-backup', { meta: { app: 'fluidd', type: 'settings-backup' }, data: {} })).toBe(false)
    expect(isFluiddContent('settings-backup', { meta: { app: 'Fluidd', type: 'other' }, data: {} })).toBe(false)
    expect(isFluiddContent('42', { meta: { app: 'Fluidd', type: 42 }, data: {} })).toBe(false)
    expect(isFluiddContent('settings-backup', { meta: { app: { name: 'Fluidd' }, type: 'settings-backup' }, data: {} })).toBe(false)
  })

  it('rejects an envelope with no data property at all', () => {
    expect(isFluiddContent('settings-backup', { meta: { app: 'Fluidd', type: 'settings-backup' } })).toBe(false)
  })
})
