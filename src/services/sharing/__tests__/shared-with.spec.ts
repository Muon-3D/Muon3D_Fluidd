import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as sharing from '../api'
import { sharedWith } from '../shared-with'
import { forgetSharedWith } from '../shared-with-cache'
import type { PrinterShare } from '@/services/account/api'

const share = (id: string, email: string): PrinterShare => ({ id, printer_id: 'p1', email, role: 'operator', ends_at: null, created_at: 1 })
const answer = (shares: PrinterShare[]) => ({ ok: true as const, value: shares })

describe('who a printer is shared with (privacy across accounts)', () => {
  beforeEach(() => {
    forgetSharedWith()
    vi.restoreAllMocks()
  })

  it('keeps each account\'s read apart for the same printer id', async () => {
    const spy = vi.spyOn(sharing, 'loadShares')
      .mockResolvedValueOnce(answer([share('s1', 'old@example.test')]))
      .mockResolvedValueOnce(answer([]))
    expect((await sharedWith('acct-old', 'p1'))?.count).toBe(1)
    expect((await sharedWith('acct-new', 'p1'))?.count).toBe(0)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('signing out mid-request: the old read is dropped and a new account sees nothing from it', async () => {
    let finish: (value: ReturnType<typeof answer>) => void = () => {}
    const spy = vi.spyOn(sharing, 'loadShares')
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce(answer([]))
    const inFlight = sharedWith('acct-old', 'p1')
    forgetSharedWith() // dropSession
    finish(answer([share('s1', 'old@example.test')]))
    expect(await inFlight).toBeNull()
    // The next account asks afresh and gets its own answer, not the old one's.
    const next = await sharedWith('acct-new', 'p1')
    expect(next?.count).toBe(0)
    expect(spy).toHaveBeenCalledTimes(2)
    // Not even the old account id (a quick sign-back-in) is served from the dropped read.
    spy.mockResolvedValueOnce(answer([]))
    expect((await sharedWith('acct-old', 'p1'))?.count).toBe(0)
  })

  it('forgets one printer on request and reads it again', async () => {
    const spy = vi.spyOn(sharing, 'loadShares').mockResolvedValue(answer([]))
    await sharedWith('a', 'p1')
    await sharedWith('a', 'p2')
    forgetSharedWith('p1')
    await sharedWith('a', 'p1')
    await sharedWith('a', 'p2')
    expect(spy).toHaveBeenCalledTimes(3)
  })
})
