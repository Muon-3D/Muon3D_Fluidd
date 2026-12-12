import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessUnavailable } from '@/services/muon-access/api'
import type { AccessState } from '@/services/muon-access/api'
import { readSecretAccess, secretAccess } from '../secret-access'

const access = vi.hoisted(() => {
  class AccessUnavailable extends Error {
    constructor () {
      super('fake: this printer has no access settings')
      this.name = 'AccessUnavailable'
    }
  }
  return { AccessUnavailable, get: vi.fn() }
})

vi.mock('@/services/muon-access/api', () => ({
  AccessUnavailable: access.AccessUnavailable,
  currentPrinterAccess: () => ({ get: access.get })
}))

type Entry = AccessState['entry']
type Level = AccessState['you']['level']

function state (entry: Entry, level: Level) {
  return { entry, you: { level } }
}

describe('secretAccess', () => {
  it('hides the secret when nothing is known of the printer', () => {
    expect(secretAccess(null)).toBe('hidden')
  })

  it.each(['signed-out-guest', 'signed-in-guest', 'member', 'admin'] as const)('shows the secret on an open printer to a %s', level => {
    expect(secretAccess(state('open', level))).toBe('shown')
  })

  it.each(['member', 'admin'] as const)('shows the secret on a protected printer to a %s', level => {
    expect(secretAccess(state('protected', level))).toBe('shown')
  })

  it.each(['signed-out-guest', 'signed-in-guest'] as const)('hides the secret on a protected printer from a %s', level => {
    expect(secretAccess(state('protected', level))).toBe('hidden')
  })

  it('hides the secret for any entry it does not know, rather than guessing', () => {
    expect(secretAccess({ entry: 'locked-down', you: { level: 'admin' } } as unknown as ReturnType<typeof state>)).toBe('hidden')
    expect(secretAccess({ entry: undefined, you: { level: 'admin' } } as unknown as ReturnType<typeof state>)).toBe('hidden')
    expect(secretAccess({ entry: '', you: { level: 'member' } } as unknown as ReturnType<typeof state>)).toBe('hidden')
  })
})

describe('readSecretAccess', () => {
  beforeEach(() => {
    access.get.mockReset()
  })

  it('asks the printer on screen and follows what it answers', async () => {
    access.get.mockResolvedValueOnce(state('open', 'signed-out-guest'))
    await expect(readSecretAccess()).resolves.toBe('shown')

    access.get.mockResolvedValueOnce(state('protected', 'member'))
    await expect(readSecretAccess()).resolves.toBe('shown')

    access.get.mockResolvedValueOnce(state('protected', 'signed-in-guest'))
    await expect(readSecretAccess()).resolves.toBe('hidden')
  })

  it('hides the secret when the printer answers with nothing known', async () => {
    access.get.mockResolvedValueOnce(null)
    await expect(readSecretAccess()).resolves.toBe('hidden')
  })

  it('shows the secret when the printer has no access settings at all', async () => {
    access.get.mockRejectedValueOnce(new AccessUnavailable())
    await expect(readSecretAccess()).resolves.toBe('shown')
    expect(AccessUnavailable).toBe(access.AccessUnavailable)
  })

  it('hides the secret on any other failure, never on a guess', async () => {
    const failures = [
      new TypeError('socket closed (fake)'),
      new Error('printer refused (fake)'),
      Object.assign(new Error('refused (fake)'), { name: 'AccessRefused', status: 403 }),
      'a string, not an error',
      null
    ]
    for (const failure of failures) {
      access.get.mockRejectedValueOnce(failure)
      await expect(readSecretAccess(), String(failure)).resolves.toBe('hidden')
    }
  })

  it('asks the printer once per call', async () => {
    access.get.mockResolvedValue(state('open', 'admin'))
    await readSecretAccess()
    await readSecretAccess()
    expect(access.get).toHaveBeenCalledTimes(2)
  })
})
