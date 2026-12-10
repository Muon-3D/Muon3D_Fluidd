import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount as mountWrapper } from '@vue/test-utils'

import ResetNote from '../ResetNote.vue'
import ResetBanner from '../ResetBanner.vue'
import ResetPrinters from '../ResetPrinters.vue'
import { activeReset, resetState } from '@/services/muon-setup/reset'
import { cloudState } from '@/services/muon-cloud/state'

const h = vi.hoisted(() => ({
  printers: vi.fn(),
  forget: vi.fn(),
  cloud: { account: { id: 'acct' } as unknown, printers: [] as Array<{ id: string, name: string }> }
}))

vi.mock('@/services/muon-cloud/api', () => ({ cloudApi: { printers: h.printers, forgetPrinterReset: h.forget } }))
vi.mock('@/services/muon-cloud/state', async () => {
  const Vue = (await import('vue')).default
  return { cloudState: Vue.observable(h.cloud) }
})

const mounted: Array<{ destroy: () => void }> = []
const mount = ((...args: Parameters<typeof mountWrapper>) => {
  const w = mountWrapper(...args)
  mounted.push(w)
  return w
}) as typeof mountWrapper
afterEach(() => { mounted.splice(0).forEach(w => w.destroy()) })

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const resetAt = Math.floor(new Date(2026, 11, 8, 14, 20).getTime() / 1000)
const answer = (...ids: string[]) => ({ printers: [], resets: ids.map(id => ({ printer_id: id, prev_name: 'Newt', reset_at: resetAt, was_reset: true })) })

beforeEach(() => {
  h.printers.mockReset()
  h.forget.mockReset()
  cloudState.account = { id: 'acct' } as never
  cloudState.printers = []
  resetState.notes = []
  activeReset.note = null
  localStorage.clear()
})

describe('2.22c: the New card note', () => {
  it('says what it was for its owner, and nothing for anyone else (2.22d)', async () => {
    h.printers.mockResolvedValue(answer('p1'))
    const mine = mount(ResetNote, { propsData: { printerId: 'p1' } })
    await flush()
    expect(mine.text()).toMatch(/^This was Newt\. Reset /)
    const other = mount(ResetNote, { propsData: { printerId: 'p2' } })
    await flush()
    expect(other.find('[data-tid]').exists()).toBe(false)
  })

  it('shows nothing when the console has no such field', async () => {
    h.printers.mockResolvedValue({ printers: [] })
    const w = mount(ResetNote, { propsData: { printerId: 'p1' } })
    await flush()
    expect(w.find('[data-tid]').exists()).toBe(false)
  })
})

describe('2.22g: the banner', () => {
  it('shows for the printer that answered, and keeps its old name out of the suggestions', async () => {
    h.printers.mockResolvedValue(answer('p1'))
    const w = mount(ResetBanner, { propsData: { endpointId: 'p1' } })
    await flush()
    expect(w.find('[data-tid="reset-banner"]').text()).toContain('This was Newt. It was reset')
    expect(w.text()).toContain('Only you and people it was shared with can see this.')
    expect(activeReset.note?.prevName).toBe('Newt')
  })

  it('is absent when the printer is unknown or has no note', async () => {
    h.printers.mockResolvedValue(answer('p1'))
    const w = mount(ResetBanner, { propsData: { endpointId: '' } })
    await flush()
    expect(w.find('[data-tid="reset-banner"]').exists()).toBe(false)
    expect(activeReset.note).toBeNull()
  })
})

describe('2.22e: the old card', () => {
  it('lists a reset printer that is not in the account, and Forget has an Undo', async () => {
    vi.useFakeTimers()
    try {
      h.printers.mockResolvedValue(answer('p1'))
      h.forget.mockResolvedValue({})
      const w = mount(ResetPrinters)
      await vi.advanceTimersByTimeAsync(0)
      const card = w.find('[data-tid="reset-card-p1"]')
      expect(card.text()).toContain('Newt')
      expect(card.text()).toContain('Reset')
      expect(card.text()).toContain('Reset on 8 Dec · no longer in your account')
      await w.find('[data-tid="reset-forget"]').trigger('click')
      expect(w.find('[data-tid="reset-card-p1"]').exists()).toBe(false)
      await w.find('[data-tid="reset-undo-button"]').trigger('click')
      expect(w.find('[data-tid="reset-card-p1"]').exists()).toBe(true)
      expect(h.forget).not.toHaveBeenCalled()
      await w.find('[data-tid="reset-forget"]').trigger('click')
      await vi.advanceTimersByTimeAsync(6100)
      expect(h.forget).toHaveBeenCalledWith('p1')
      w.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not list a printer that is New now (2.22c has it) or in the account', async () => {
    h.printers.mockResolvedValue(answer('p1', 'p2'))
    cloudState.printers = [{ id: 'p2', name: 'Heron' }]
    const w = mount(ResetPrinters, { propsData: { newIds: ['p1'] } })
    await flush()
    expect(w.find('[data-tid="reset-old-cards"]').exists()).toBe(false)
    w.destroy()
  })
})

describe('2.22h: the toast', () => {
  it('shows once when the printer is in the account again, and Open names it', async () => {
    h.printers.mockResolvedValue(answer('p1'))
    cloudState.printers = [{ id: 'p1', name: 'Heron' }]
    const w = mount(ResetPrinters)
    await flush()
    expect(w.find('[data-tid="reset-toast"]').text()).toContain('Newt was reset and is now Heron')
    await w.find('[data-tid="reset-toast-open"]').trigger('click')
    expect(w.emitted('open')?.[0]).toEqual(['p1'])
    expect(w.find('[data-tid="reset-toast"]').exists()).toBe(false)
    w.destroy()
    // A second visit does not toast again.
    const again = mount(ResetPrinters)
    await flush()
    expect(again.find('[data-tid="reset-toast"]').exists()).toBe(false)
    again.destroy()
  })

  it('shows nothing for a printer with no note', async () => {
    h.printers.mockResolvedValue({ printers: [] })
    cloudState.printers = [{ id: 'p1', name: 'Heron' }]
    const w = mount(ResetPrinters)
    await flush()
    expect(w.find('[data-tid="reset-toast"]').exists()).toBe(false)
    w.destroy()
  })
})
