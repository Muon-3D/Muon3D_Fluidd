import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SharedWithRow from '../SharedWithRow.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { forgetSharedWith } from '@/services/sharing/shared-with-cache'
import * as sharing from '@/services/sharing/api'
import type { PrinterShare } from '@/services/account/api'

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

const person = (n: number, over: Partial<PrinterShare> = {}): PrinterShare => ({
  id: `s${n}`, printer_id: 'p1', email: `person${n}@example.test`, role: 'operator', ends_at: null, created_at: 1, ...over
})
const people = (n: number) => Array.from({ length: n }, (_, i) => person(i + 1))

function listing (value: ReturnType<typeof sharing.loadShares>) {
  return vi.spyOn(sharing, 'loadShares').mockReturnValue(value)
}
const answer = (shares: PrinterShare[]) => Promise.resolve({ ok: true as const, value: shares })

const mounted: Array<{ destroy: () => void }> = []

async function row (propsData: { printerId?: string, owner?: boolean } = {}) {
  const wrapper = mount(SharedWithRow, { propsData: { printerId: 'p1', owner: true, ...propsData } })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('SharedWithRow', () => {
  beforeEach(() => {
    forgetSharedWith()
    vi.restoreAllMocks()
    cloudState.account = { id: 'acct-1' } as typeof cloudState.account
  })

  afterEach(() => {
    // A row left alive would read again when a later test clears the cache.
    for (const wrapper of mounted.splice(0)) wrapper.destroy()
  })

  it('draws nothing when nobody is shared with', async () => {
    listing(answer([]))
    const wrapper = await row()
    expect(wrapper.find('[data-tid="shared-with"]').exists()).toBe(false)
  })

  it('says "Shared with 1" with one avatar', async () => {
    listing(answer([person(1, { name: 'Sam Example' })]))
    const wrapper = await row()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 1')
    const avatars = wrapper.findAll('[data-tid="shared-with-avatar"]')
    expect(avatars).toHaveLength(1)
    expect(avatars.at(0).text()).toBe('S')
    expect(avatars.at(0).attributes('title')).toBe('Sam Example')
    expect(wrapper.find('[data-tid="shared-with-names"]').text()).toBe('Sam Example')
    expect(wrapper.find('[data-tid="shared-with-more"]').exists()).toBe(false)
  })

  it('shows every avatar up to four, with no overflow chip', async () => {
    listing(answer(people(4)))
    const wrapper = await row()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 4')
    expect(wrapper.findAll('[data-tid="shared-with-avatar"]')).toHaveLength(4)
    expect(wrapper.find('[data-tid="shared-with-more"]').exists()).toBe(false)
  })

  it('shows four avatars and +k beyond them', async () => {
    listing(answer(people(7)))
    const wrapper = await row()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 7')
    expect(wrapper.findAll('[data-tid="shared-with-avatar"]')).toHaveLength(4)
    expect(wrapper.find('[data-tid="shared-with-more"]').text()).toBe('+3')
    expect(wrapper.find('[data-tid="shared-with-names"]').text()).toBe('person1@example.test, person2@example.test, person3@example.test, person4@example.test and 3 more')
  })

  it('does not count a share that is not accepted yet', async () => {
    listing(answer([person(1), person(2, { accepted: false })]))
    const wrapper = await row()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 1')
  })

  it('draws nothing when the console cannot list shares (unsupported) or does not answer', async () => {
    for (const unsupported of [true, false]) {
      forgetSharedWith()
      listing(Promise.resolve({ ok: false as const, unsupported, message: 'no' }))
      const wrapper = await row()
      expect(wrapper.find('[data-tid="shared-with"]').exists()).toBe(false)
    }
  })

  it('asks nothing and draws nothing when the printer is not the signed-in account\'s own', async () => {
    const spy = listing(answer(people(2)))
    const wrapper = await row({ owner: false })
    expect(wrapper.find('[data-tid="shared-with"]').exists()).toBe(false)
    expect(spy).not.toHaveBeenCalled()
  })

  it('asks nothing when signed out', async () => {
    cloudState.account = null
    const spy = listing(answer(people(2)))
    const wrapper = await row()
    expect(wrapper.find('[data-tid="shared-with"]').exists()).toBe(false)
    expect(spy).not.toHaveBeenCalled()
  })

  it('reads again after the people changed (an invite or a removal)', async () => {
    const spy = listing(answer(people(2)))
    const wrapper = await row()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 2')
    spy.mockReturnValue(answer(people(1)))
    forgetSharedWith('p1')
    await flushPromises()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 1')
  })

  it('asks nothing for a printer with no account id', async () => {
    const spy = listing(answer(people(2)))
    await row({ printerId: '' })
    expect(spy).not.toHaveBeenCalled()
  })

  it('draws nothing at first, so the card never waits for the people', async () => {
    let finish: (value: Awaited<ReturnType<typeof answer>>) => void = () => {}
    listing(new Promise(resolve => { finish = resolve }))
    const wrapper = mount(SharedWithRow, { propsData: { printerId: 'p1', owner: true } })
    mounted.push(wrapper)
    expect(wrapper.find('[data-tid="shared-with"]').exists()).toBe(false)
    finish({ ok: true, value: people(2) })
    await flushPromises()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 2')
  })

  it('ignores a slower read that started before a share changed', async () => {
    let finish: (value: Awaited<ReturnType<typeof answer>>) => void = () => {}
    const spy = listing(new Promise(resolve => { finish = resolve }))
    const wrapper = await row()
    spy.mockReturnValue(answer(people(1)))
    forgetSharedWith('p1')
    await flushPromises()
    finish({ ok: true, value: people(3) })
    await flushPromises()
    expect(wrapper.find('[data-tid="shared-with-label"]').text()).toBe('Shared with 1')
    expect(wrapper.find('[data-tid="shared-with-names"]').classes()).toContain('d-sr-only')
  })

  it('reads each printer once however often its card is drawn', async () => {
    const spy = listing(answer(people(2)))
    await row()
    await row()
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
