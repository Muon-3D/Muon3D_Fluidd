import { afterEach, expect, it, vi } from 'vitest'
import { checkApproval, readApproval } from '../app-approval'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('preserves leading zeroes and caps the approval lifetime at two minutes', () => {
  vi.useFakeTimers()
  vi.setSystemTime(100000)
  expect(readApproval({ number: '03', expires_at: 900 })).toEqual({ number: '03', expiresAt: 220000 })
  expect(readApproval({ number: '03', expires_at: 100 })).toBeUndefined()
  expect(readApproval({ number: '1234', expires_at: 200 })).toBeUndefined()
  expect(readApproval({ number: '03' })).toBeUndefined()
  expect(readApproval(undefined)).toBeUndefined()
})

it('requires a server-issued session to complete an approved challenge', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'approved' }))))
  await expect(checkApproval('fixture', new AbortController().signal)).rejects.toThrow('Invalid approval response')
})
