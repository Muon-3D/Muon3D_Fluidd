import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ShareSheet from '../ShareSheet.vue'
import type { Sharing } from '@/services/sharing/api'
import * as sharedWith from '@/services/sharing/shared-with-cache'
import type { PrinterInvite, PrinterShare } from '@/services/account/api'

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

const NOW = Math.floor(Date.now() / 1000)
const alex: PrinterShare = { id: 's1', printer_id: 'p1', email: 'alex@example.com', name: 'Alex Example', role: 'manager', ends_at: null, created_at: NOW }
const sam: PrinterShare = { id: 's2', printer_id: 'p1', email: 'sam@example.com', name: 'Sam Example', role: 'operator', ends_at: null, created_at: NOW }
const priya: PrinterShare = { id: 's3', printer_id: 'p1', email: 'priya@example.com', role: 'viewer', ends_at: null, created_at: NOW }
const pending: PrinterInvite = { id: 'i1', printer_id: 'p1', email: 'workshop@example.com', role: 'operator', ends_at: null, created_at: NOW - 2 * 86400 }

const ok = <T>(value: T) => ({ ok: true as const, value })
const full = (over: Partial<Sharing> = {}): Sharing => ({ shares: ok([alex, sam, priya]), invites: ok([pending]), links: ok([]), ...over })

const settle = () => new Promise(resolve => setTimeout(resolve))
const mountSheet = async (sharing: Sharing = full(), props: Record<string, unknown> = {}) => {
  api.loadSharing.mockResolvedValue(sharing)
  const wrapper = mount(ShareSheet as any, {
    propsData: { value: true, printerId: 'p1', printerName: 'Workshop M1', owner: { name: 'Jack E', email: 'jack@example.com' }, ...props },
    stubs: { FrameIcon: true }
  })
  await settle()
  return wrapper
}
const text = (w: any, tid: string) => w.find(`[data-tid="${tid}"]`).text()

describe('the share sheet (frame 2.20, KAN-9365)', () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset()
    api.invite.mockResolvedValue(ok(pending))
    api.resendInvite.mockResolvedValue(ok(pending))
    api.cancelInvite.mockResolvedValue(ok(undefined))
    api.changeLevel.mockResolvedValue(ok(sam))
    api.removePerson.mockResolvedValue(ok(undefined))
    api.linkOn.mockResolvedValue(ok({}))
    api.linkOff.mockResolvedValue(ok(undefined))
  })

  it('shows the owner, the people with what each can do, the pending invites and the link switch', async () => {
    const w = await mountSheet()
    expect(w.find('h2').text()).toBe('Share Workshop M1')
    expect(text(w, 'share-owner')).toContain('Jack E (you)')
    expect(text(w, 'share-owner')).toContain('Owner')
    expect(w.text()).toContain('People · 3')
    expect((w.find('[data-tid="share-level-s1"]').element as HTMLSelectElement).value).toBe('manage') // Can manage, read from the console's manager role
    expect((w.find('[data-tid="share-level-s2"]').element as HTMLSelectElement).value).toBe('print')
    expect((w.find('[data-tid="share-level-s3"]').element as HTMLSelectElement).value).toBe('view')
    expect(w.text()).toContain('Pending invites · 1')
    expect(text(w, 'share-invite-i1')).toContain('workshop@example.com')
    expect(text(w, 'share-invite-i1')).toContain('Can print · invited 2 days ago')
    expect(text(w, 'share-link-state')).toBe('Anyone with the link · off')
    expect(w.text()).toContain('Can view sees status and the camera.')
    expect(w.text()).toContain('Can manage also changes settings and shares.')
  })

  it('offers only the levels the console can store when inviting, and Can manage only to someone who already has it', async () => {
    const w = await mountSheet()
    expect(w.find('[data-tid="share-level"]').findAll('option').wrappers.map(o => o.text())).toEqual(['Can view', 'Can print'])
    expect(w.find('[data-tid="share-level-s1"]').findAll('option').wrappers.map(o => o.text())).toEqual(['Can view', 'Can print', 'Can manage'])
    expect(w.find('[data-tid="share-level-s2"]').findAll('option').wrappers.map(o => o.text())).toEqual(['Can view', 'Can print'])
  })

  it('invites by email at the chosen level, and clears the box', async () => {
    const w = await mountSheet()
    const invite = w.find('[data-tid="share-invite"]')
    expect((invite.element as HTMLButtonElement).disabled).toBe(true)
    await w.find('[data-tid="share-email"]').setValue('not an address')
    expect((invite.element as HTMLButtonElement).disabled).toBe(true)
    await w.find('[data-tid="share-email"]').setValue('new@example.com')
    await w.find('[data-tid="share-level"]').setValue('view')
    await w.find('[data-tid="share-invite-form"]').trigger('submit')
    await settle()
    expect(api.invite).toHaveBeenCalledWith('p1', 'new@example.com', 'view')
    expect(text(w, 'share-message')).toBe('Invitation sent to new@example.com.')
    expect((w.find('[data-tid="share-email"]').element as HTMLInputElement).value).toBe('')
    expect(api.loadSharing).toHaveBeenCalledTimes(2) // read again
    expect(w.emitted('changed')).toHaveLength(1)
  })

  it('tells the owner card to read who the printer is shared with again after an invite and after a removal, and not after a failure', async () => {
    const forget = vi.spyOn(sharedWith, 'forgetSharedWith')
    const w = await mountSheet()
    await w.find('[data-tid="share-email"]').setValue('new@example.com')
    await w.find('[data-tid="share-invite-form"]').trigger('submit')
    await settle()
    expect(forget).toHaveBeenCalledTimes(1)
    expect(forget).toHaveBeenLastCalledWith('p1')
    await w.find('[data-tid="share-remove-s3"]').trigger('click')
    await settle()
    expect(forget).toHaveBeenCalledTimes(2)
    api.removePerson.mockResolvedValue({ ok: false, unsupported: false, message: 'No.' })
    await w.find('[data-tid="share-remove-s2"]').trigger('click')
    await settle()
    expect(forget).toHaveBeenCalledTimes(2)
    forget.mockRestore()
  })

  it('resends, cancels, changes a role and removes a person', async () => {
    const w = await mountSheet()
    await w.find('[data-tid="share-resend-i1"]').trigger('click')
    await settle()
    expect(api.resendInvite).toHaveBeenCalledWith('p1', pending)
    await w.find('[data-tid="share-cancel-i1"]').trigger('click')
    await settle()
    expect(api.cancelInvite).toHaveBeenCalledWith('p1', 'i1')
    await w.find('[data-tid="share-level-s2"]').setValue('view')
    await settle()
    expect(api.changeLevel).toHaveBeenCalledWith('p1', sam, 'view')
    await w.find('[data-tid="share-remove-s3"]').trigger('click')
    await settle()
    expect(api.removePerson).toHaveBeenCalledWith('p1', 's3')
    expect(text(w, 'share-message')).toContain("can't use Workshop M1 any more")
  })

  it('never turns the link on from the sheet: the switch is off, not clickable, and the reason is shown', async () => {
    const w = await mountSheet()
    const sw = w.find('[data-tid="share-link-switch"]')
    expect(sw.attributes('aria-checked')).toBe('false')
    expect((sw.element as HTMLButtonElement).disabled).toBe(true)
    expect(text(w, 'share-link-state')).toBe('Anyone with the link · off')
    expect(text(w, 'share-link-why')).toBe('A link can be forwarded to anyone, so printers are shared with named people only.')
    await sw.trigger('click')
    await settle()
    expect(api.linkOn).not.toHaveBeenCalled()
    expect(api.linkOff).not.toHaveBeenCalled()
  })

  it('shows a link made elsewhere as on, and can turn it off', async () => {
    const link = { id: 'l1' }
    const on = await mountSheet(full({ links: ok([link] as never) }))
    expect(text(on, 'share-link-state')).toBe('Anyone with the link · on')
    await on.find('[data-tid="share-link-switch"]').trigger('click')
    await settle()
    expect(api.linkOff).toHaveBeenCalledWith('p1', [link])
    expect(api.linkOn).not.toHaveBeenCalled()
  })

  it('says what the console said when a change fails, and changes nothing on screen', async () => {
    api.invite.mockResolvedValue({ ok: false, unsupported: false, message: 'That address is already invited.' })
    const w = await mountSheet()
    await w.find('[data-tid="share-email"]').setValue('new@example.com')
    await w.find('[data-tid="share-invite-form"]').trigger('submit')
    await settle()
    expect(text(w, 'share-problem')).toBe('That address is already invited.')
    expect((w.find('[data-tid="share-email"]').element as HTMLInputElement).value).toBe('new@example.com') // kept to try again
    expect(w.emitted('changed')).toBeUndefined()
  })

  it('hides what the console has no route for: no invites, no link switch', async () => {
    const gone = { ok: false as const, unsupported: true, message: '' }
    const w = await mountSheet(full({ invites: gone, links: gone }))
    expect(w.find('[data-tid="share-invite-form"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Pending invites')
    expect(w.find('[data-tid="share-link-switch"]').exists()).toBe(false)
    expect(w.text()).toContain('People · 3')
  })

  it('says so when the people cannot be read, and shows no people', async () => {
    const w = await mountSheet(full({ shares: { ok: false, unsupported: false, message: 'Only the owner can see this.' } }))
    expect(text(w, 'share-load-problem')).toBe('Only the owner can see this.')
    expect(w.text()).not.toContain('People ·')
  })

  it('without permission to manage, shows the rows and takes every control away', async () => {
    const w = await mountSheet(full({ links: ok([{ id: 'l1' }] as never) }), { canManage: false })
    expect(w.find('[data-tid="share-invite-form"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-level-s2"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-remove-s2"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-resend-i1"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-cancel-i1"]').exists()).toBe(false)
    expect(w.find('[data-tid="share-link-switch"]').exists()).toBe(false)
    expect(text(w, 'share-invite-i1')).toContain('workshop@example.com') // the rows stay
    expect(w.text()).toContain('Can print')
  })

  it('says no one else yet, and closes with the button, the scrim and Escape from anywhere', async () => {
    const w = await mountSheet(full({ shares: ok([]), invites: ok([]) }))
    expect(text(w, 'share-no-people')).toBe('No one else yet. People you invite appear here.')
    await w.find('[data-tid="share-close"]').trigger('click')
    await w.find('.sshare__scrim').trigger('click')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(w.emitted('input')).toEqual([[false], [false], [false]])
    w.destroy()
  })

  it('moves focus into the sheet when it opens, and stops listening for Escape once closed', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    api.loadSharing.mockResolvedValue(full())
    const w = mount(ShareSheet as any, { attachTo: host, propsData: { value: true, printerId: 'p1', printerName: 'W' }, stubs: { FrameIcon: true } })
    await settle()
    expect(document.activeElement).toBe(w.find('[data-tid="share-email"]').element)
    await w.setProps({ value: false })
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(w.emitted('input')).toBeUndefined()
    w.destroy()
    host.remove()
  })

  it('puts a role box back to what the console says when the change fails', async () => {
    api.changeLevel.mockResolvedValue({ ok: false, unsupported: false, message: 'Not allowed.' })
    const w = await mountSheet()
    await w.find('[data-tid="share-level-s2"]').setValue('view')
    await settle()
    expect(text(w, 'share-problem')).toBe('Not allowed.')
    expect((w.find('[data-tid="share-level-s2"]').element as HTMLSelectElement).value).toBe('print')
  })

  it('renders nothing while closed, and reads when opened', async () => {
    api.loadSharing.mockResolvedValue(full())
    const w = mount(ShareSheet as any, { propsData: { value: false, printerId: 'p1', printerName: 'W' }, stubs: { FrameIcon: true } })
    expect(w.find('[data-tid="share-sheet"]').exists()).toBe(false)
    expect(api.loadSharing).not.toHaveBeenCalled()
    await w.setProps({ value: true })
    await settle()
    expect(api.loadSharing).toHaveBeenCalledWith('p1')
  })
})
