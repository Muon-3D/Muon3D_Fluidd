import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PrinterShareFlow from '../PrinterShareFlow.vue'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

const api = vi.hoisted(() => ({
  loadSharing: vi.fn(),
  invite: vi.fn(),
  resendInvite: vi.fn(),
  cancelInvite: vi.fn(),
  changeLevel: vi.fn(),
  removePerson: vi.fn(),
  linkOn: vi.fn(),
  linkOff: vi.fn()
}))
vi.mock('@/services/sharing/api', () => api)

const ok = <T>(value: T) => ({ ok: true as const, value })
const cloudEntry = { key: 'cloud:p1', section: 'cloud', name: 'Workshop M1', cloud: { id: 'p1', name: 'Workshop M1' } } as unknown as DirectoryEntry
const localEntry = { key: 'local:w', section: 'local', name: 'Workshop M1' } as unknown as DirectoryEntry
const dir = (cloud: DirectoryEntry[] = [], local: DirectoryEntry[] = []) => ({ cloud, local, found: [] })
const jack = { id: 'a1', name: 'Jack E', email: 'jack@example.com' }
const settle = () => new Promise(resolve => setTimeout(resolve))
const unsupported = { ok: false as const, unsupported: true, message: 'x' }

const make = (propsData: Record<string, unknown>) => mount(PrinterShareFlow as any, {
  propsData,
  mocks: { $vuetify: { breakpoint: { xsOnly: false } } },
  stubs: { FrameIcon: true, PrinterStill: true }
})

describe('share from the printers list (frame 2.7, KAN-9484)', () => {
  beforeEach(() => {
    vi.useRealTimers()
    for (const fn of Object.values(api)) fn.mockReset()
    api.loadSharing.mockResolvedValue({ shares: ok([]), invites: ok([]), links: ok([]) })
    api.invite.mockResolvedValue(ok({}))
  })
  afterEach(() => { vi.useRealTimers() })

  it('signed in: the drawer opens on the printer with the owner row and the empty people copy', async () => {
    const w = make({ account: jack, directory: dir([cloudEntry]) })
    ;(w.vm as any).start(cloudEntry)
    await settle()
    expect(w.find('h2').text()).toBe('Share Workshop M1')
    expect(api.loadSharing).toHaveBeenCalledWith('p1')
    expect(w.find('[data-tid="share-owner"]').text()).toContain('Jack E (you)')
    expect(w.find('[data-tid="share-no-people"]').exists()).toBe(true)
  })

  it('"Can print" is the default and is written as the console role operator; Can view as viewer', async () => {
    const w = make({ account: jack, directory: dir([cloudEntry]) })
    ;(w.vm as any).start(cloudEntry)
    await settle()
    const select = w.find('[data-tid="share-level"]')
    expect((select.element as HTMLSelectElement).value).toBe('print')
    await w.find('[data-tid="share-email"]').setValue('workshop@example.com')
    await w.find('[data-tid="share-invite-form"]').trigger('submit')
    expect(api.invite).toHaveBeenLastCalledWith('p1', 'workshop@example.com', 'print')
    await select.setValue('view')
    await w.find('[data-tid="share-email"]').setValue('b@example.com')
    await w.find('[data-tid="share-invite-form"]').trigger('submit')
    expect(api.invite).toHaveBeenLastCalledWith('p1', 'b@example.com', 'view')
  })

  it('does not offer the link on: the sheet only reads links the console already has', async () => {
    const w = make({ account: jack, directory: dir([cloudEntry]) })
    ;(w.vm as any).start(cloudEntry)
    await settle()
    expect(api.linkOn).not.toHaveBeenCalled()
  })

  it('a printer shared with the account opens read-only: no invite form', async () => {
    const shared = { ...cloudEntry, cloud: { id: 'p1', name: 'Workshop M1', shared: true, role: 'operator' } } as unknown as DirectoryEntry
    const w = make({ account: jack, directory: dir([shared]) })
    ;(w.vm as any).start(shared)
    await settle()
    expect(w.find('[data-tid="share-invite-form"]').exists()).toBe(false)
  })

  it('when the console has no sharing routes the drawer stays inert: no error, no invite form', async () => {
    api.loadSharing.mockResolvedValue({ shares: unsupported, invites: unsupported, links: unsupported })
    const w = make({ account: jack, directory: dir([cloudEntry]) })
    ;(w.vm as any).start(cloudEntry)
    await settle()
    expect(w.find('[data-tid="share-sheet"]').exists()).toBe(true)
    expect(w.find('[data-tid="share-invite-form"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-load-problem"]').exists()).toBe(false)
    expect(w.find('[role="alert"]').exists()).toBe(false)
  })

  it('signed in but the printer is only on this network: a note, no drawer', async () => {
    const w = make({ account: jack, directory: dir([], [localEntry]) })
    ;(w.vm as any).start(localEntry)
    await settle()
    expect(w.find('[data-tid="share-sheet"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-toast"]').text()).toContain('Link Workshop M1 to your account first')
  })

  it('signed out: the account-needed sheet; Sign in asks the page to sign in and stores nothing', async () => {
    const w = make({ account: null, directory: dir([], [localEntry]) })
    ;(w.vm as any).start(localEntry)
    await settle()
    await w.find('[data-tid="account-needed-sign-in"]').trigger('click')
    expect(w.emitted('sign-in')).toHaveLength(1)
    expect(window.localStorage.getItem('muon.share-intent')).toBeNull()
  })

  it('after sign-in nothing opens by itself: one "Signed in as … Tap Share again" strip, then it clears', async () => {
    vi.useFakeTimers()
    const w = make({ account: null, directory: dir([], [localEntry]) })
    ;(w.vm as any).start(localEntry)
    await vi.advanceTimersByTimeAsync(10)
    await w.find('[data-tid="account-needed-sign-in"]').trigger('click')
    await w.setProps({ account: jack, directory: dir([cloudEntry]) })
    await vi.advanceTimersByTimeAsync(10)
    expect(w.find('[data-tid="share-sheet"]').exists()).toBe(false)
    expect(api.loadSharing).not.toHaveBeenCalled()
    expect(w.find('[data-tid="share-toast"]').text()).toBe('Signed in as Jack E. Tap Share again.')
    await vi.advanceTimersByTimeAsync(4100)
    await w.vm.$nextTick()
    expect(w.find('[data-tid="share-toast"]').text()).toBe('')
    // Signing out and in again later, with no Share started: no second strip.
    await w.setProps({ account: null })
    await w.setProps({ account: jack })
    await w.vm.$nextTick()
    expect(w.find('[data-tid="share-toast"]').text()).toBe('')
  })

  it('a sign-in cancelled, then a later unrelated sign-in: no strip and no drawer', async () => {
    const w = make({ account: null, directory: dir([], [localEntry]) })
    ;(w.vm as any).start(localEntry)
    await settle()
    await w.find('[data-tid="account-needed-sign-in"]').trigger('click')
    ;(w.vm as any).cancelSignIn()
    await w.setProps({ account: jack })
    await settle()
    expect(w.find('[data-tid="share-toast"]').text()).toBe('')
    expect(w.find('[data-tid="share-sheet"]').exists()).toBe(false)
  })

  it('a fresh load with the account (as after a redirect) opens nothing and says nothing', async () => {
    const w = make({ account: jack, directory: dir([cloudEntry]) })
    await settle()
    expect(w.find('[data-tid="share-sheet"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-toast"]').text()).toBe('')
  })

  it('the status region stays mounted, empty until it has something to say', async () => {
    const w = make({ account: jack, directory: dir([cloudEntry]) })
    const region = w.find('[role="status"]')
    expect(region.exists()).toBe(true)
    expect(region.text()).toBe('')
  })
})
