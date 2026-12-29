import { expect, it, vi } from 'vitest'

vi.mock('@/App.vue', () => ({ default: {} }))
vi.mock('@/router', () => ({ default: {} }))
vi.mock('@/init', () => ({ appInit: vi.fn(() => new Promise(() => {})) }))
vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn(), fetchFirstPage: vi.fn() }))
vi.mock('@/services/startup/session-start', () => ({ startSession: vi.fn() }))
vi.mock('@/services/foreign-printers/store', () => ({ readForeignOutcome: vi.fn() }))

it('reads saved browser printers during the session check without publishing or opening them', async () => {
  const { startSession } = await import('../session-start')
  const { readForeignOutcome } = await import('@/services/foreign-printers/store')
  const { foreignRegistry } = await import('@/services/foreign-printers/registry')
  const { appInit } = await import('@/init')
  let finish!: () => void
  const known = new Promise<void>(resolve => { finish = resolve })
  vi.mocked(startSession).mockReturnValue({ known, checked: Promise.resolve() })
  vi.mocked(readForeignOutcome).mockResolvedValue({
    status: 'ok',
    records: [{ id: 'saved', kind: 'moonraker', name: '', host: location.host, via: 'direct', formFactor: 'enclosed', credentialsRef: null, addedAt: 0 }]
  })
  await import('@/main')
  expect(readForeignOutcome).toHaveBeenCalledOnce()
  expect(foreignRegistry.unreadable).toBe(false)
  expect(foreignRegistry.records).toEqual([])
  expect(appInit).not.toHaveBeenCalled()
  finish()
  await known
  expect(appInit).toHaveBeenCalledOnce()
  expect(foreignRegistry.records).toEqual([])
  expect(readForeignOutcome).toHaveBeenCalledOnce()
})
