import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SharingCentre from '../SharingCentre.vue'
import { cloudState } from '@/services/muon-cloud/state'

const svc = vi.hoisted(() => ({ loadApprovals: vi.fn(), loadSharing: vi.fn() }))
vi.mock('@/services/account/state', () => ({ accountState: { approvals: null }, loadApprovals: svc.loadApprovals }))
vi.mock('@/services/sharing/api', () => ({ loadSharing: svc.loadSharing }))

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))
const none = { ok: true, value: [] }

function centre () {
  return mount(SharingCentre, { stubs: { M3Dialog: { template: '<div><slot /></div>' } } })
}

beforeEach(() => {
  cloudState.printers = [{ id: 'p1', name: 'Elm', shared: false }] as never
  svc.loadSharing.mockResolvedValue({ shares: none, invites: none, links: none })
})

describe('the sharing centre while the waiting requests are read (KAN-12443)', () => {
  it('says Loading, then Only you', async () => {
    let read: () => void = () => {}
    svc.loadApprovals.mockReturnValue(new Promise<void>(resolve => { read = resolve }))
    const w = centre()
    await flushPromises()
    const printer = () => w.find('[data-tid="centre-printer-p1"]').text()
    expect(printer()).toContain('Loading…')
    expect(printer()).not.toContain('Only you.')
    read()
    await flushPromises()
    expect(printer()).toContain('Only you.')
    expect(printer()).not.toContain('Loading…')
    w.destroy()
  })
})
