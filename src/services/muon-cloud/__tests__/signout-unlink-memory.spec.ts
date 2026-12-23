import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cloudApi } from '../api'
import { cloudState, signOut, unlinkOwnedPrinter, wasJustUnlinked } from '../state'

vi.mock('../iroh', () => ({ browserEndpoint: vi.fn(), forgetBrowserKey: vi.fn(), IrohPrinter: class {} }))
vi.mock('../centralLogin', async importActual => ({ ...await importActual<typeof import('../centralLogin')>(), signOutCentral: vi.fn() }))

const account = { id: 'owner', name: 'Owner', email: 'owner@example.test', created_at: 1 }
const id = 'ab'.repeat(32)
const printer = { id, name: 'Newt', model: 'M1', version: '1', linked_at: 1, last_seen: 1, online: false, online_since: null, shared: false }

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(cloudApi, 'signOut').mockResolvedValue({ ok: true })
  vi.spyOn(cloudApi, 'unlinkPrinter').mockResolvedValue({ ok: true })
})
afterEach(async () => {
  await signOut()
  vi.restoreAllMocks()
  localStorage.clear()
})

it('signing out forgets what this browser just unlinked and the account\'s saved link history', async () => {
  cloudState.account = account
  cloudState.printers = [printer]
  expect(await unlinkOwnedPrinter(account, printer)).toBe('unlinked')
  expect(wasJustUnlinked(id)).toBe(true)
  expect(localStorage.getItem('muon.cloud.links.owner')).not.toBeNull()
  await signOut()
  expect(wasJustUnlinked(id)).toBe(false)
  expect(localStorage.getItem('muon.cloud.links.owner')).toBeNull()
})
