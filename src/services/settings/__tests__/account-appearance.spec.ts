import { beforeEach, expect, it, vi } from 'vitest'
import { AccountAppearance } from '../account-appearance'
import { accountRequest } from '@/services/account/client'

vi.mock('@/services/account/client', () => ({ accountRequest: vi.fn() }))
vi.mock('@/services/muon-cloud/api', () => ({ storedToken: () => 'fixture-session' }))

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
})

it('ignores late results after switching accounts and restores the guest theme', async () => {
  const theme = new AccountAppearance()
  theme.save({ mode: 'auto' })
  const apply = vi.fn()
  let complete!: (value: unknown) => void
  vi.mocked(accountRequest).mockReturnValueOnce(new Promise(resolve => { complete = resolve })).mockResolvedValueOnce({ mode: 'light' })
  const first = theme.switchTo('a', apply)
  await theme.switchTo('b', apply)
  complete({ mode: 'dark' })
  await first
  expect(theme.read()?.mode).toBe('light')
  await theme.switchTo(null, apply)
  expect(theme.read()).toEqual({ mode: 'auto' })
})

it('keeps edits made during load, validates the response and patches only the change', async () => {
  const theme = new AccountAppearance()
  vi.mocked(accountRequest).mockResolvedValueOnce({ mode: 'light', color: '#abcdef', banner: 'ignored' })
  const load = theme.switchTo('a', vi.fn())
  await theme.save({ mode: 'auto' })
  await load
  expect(theme.read()).toEqual({ mode: 'auto', color: '#abcdef' })
  expect(accountRequest).toHaveBeenLastCalledWith('PATCH', '/v1/me/ui-preferences', { mode: 'auto' }, { token: 'fixture-session' })
  expect(localStorage.getItem('muon3d.appearance')).toBeNull()
})

it('only offers an explicit signed-in preference for first-use migration', async () => {
  const theme = new AccountAppearance()
  vi.mocked(accountRequest).mockResolvedValueOnce({ color: '#abcdef' }).mockResolvedValueOnce({ mode: 'light' })
  await theme.switchTo('a', vi.fn())
  expect(theme.accountMode).toBeUndefined()
  const read = theme.switchTo('b', vi.fn())
  expect(theme.accountMode).toBeUndefined()
  await read
  expect(theme.accountMode).toBe('light')
  await theme.switchTo(null, vi.fn())
  expect(theme.accountMode).toBeUndefined()
})
