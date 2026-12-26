import { describe, expect, it } from 'vitest'
import { isFluiddContent, toFluiddContent } from '../fluidd-content'

function content (over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    meta: { app: 'Fluidd', version: '0.0.0-test', type: 'settings' },
    data: { fake: 'contents' },
    ...over
  }
}

describe('isFluiddContent', () => {
  it('accepts Fluidd content of the type asked for', () => {
    expect(isFluiddContent('settings', content())).toBe(true)
    expect(isFluiddContent('settings', content({ extra: 'ignored' }))).toBe(true)
    expect(isFluiddContent('settings', content({
      meta: { app: 'Fluidd', version: '1', type: 'settings', extra: true }
    }))).toBe(true)
  })

  it('accepts any data, including none worth mentioning', () => {
    for (const data of [null, undefined, 0, '', [], { nested: [1, 2] }]) {
      expect(isFluiddContent('settings', content({ data })), String(data)).toBe(true)
    }
  })

  it('rejects content of another type', () => {
    expect(isFluiddContent('other', content())).toBe(false)
    expect(isFluiddContent('Settings', content())).toBe(false)
    expect(isFluiddContent('', content())).toBe(false)
  })

  it.each([
    null,
    undefined,
    'Fluidd',
    42,
    true,
    [],
    {},
    { data: {} },
    { meta: null, data: {} },
    { meta: 'Fluidd', data: {} },
    { meta: { type: 'settings' }, data: {} },
    { meta: { app: 'fluidd', type: 'settings' }, data: {} },
    { meta: { app: 'OtherApp', type: 'settings' }, data: {} },
    { meta: { app: 42, type: 'settings' }, data: {} },
    { meta: { app: 'Fluidd' }, data: {} },
    { meta: { app: 'Fluidd', type: 42 }, data: {} },
    { meta: { app: 'Fluidd', type: 'settings' } }
  ] as const)('rejects %j', value => {
    expect(isFluiddContent('settings', value)).toBe(false)
  })

  it('does not need a version to recognise the content', () => {
    expect(isFluiddContent('settings', { meta: { app: 'Fluidd', type: 'settings' }, data: 1 })).toBe(true)
  })
})

describe('toFluiddContent', () => {
  it('wraps data as Fluidd content of the given type, keeping the data itself', () => {
    const data = { fake: ['contents'] }
    const out = toFluiddContent('settings', data)
    expect(out.data).toBe(data)
    expect(out.meta.app).toBe('Fluidd')
    expect(out.meta.type).toBe('settings')
    expect(out.meta.version).toBe(import.meta.env.VERSION)
    expect(isFluiddContent('settings', out)).toBe(true)
    expect(isFluiddContent('other', out)).toBe(false)
  })

  it('wraps null and primitive data too', () => {
    expect(toFluiddContent('empty', null).data).toBeNull()
    expect(isFluiddContent('empty', toFluiddContent('empty', null))).toBe(true)
    expect(toFluiddContent('count', 3).data).toBe(3)
  })
})
