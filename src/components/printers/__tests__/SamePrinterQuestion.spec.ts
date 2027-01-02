import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import SamePrinterQuestion from '../SamePrinterQuestion.vue'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))

const saved = { name: 'Maple', apiUrl: 'http://192.168.1.50', socketUrl: '', active: false }
const q = { saved, id: 'aa', name: 'Maple · E5CA', host: '192.168.1.50', why: 'moved' }

function show (questions: unknown[]) {
  const dispatch = vi.fn()
  return { dispatch, w: mount(SamePrinterQuestion, { propsData: { questions }, mocks: { $store: { dispatch } } }) }
}

describe('Is this the same printer? (KAN-13412)', () => {
  it('names both, and changes nothing before the press', () => {
    const { w, dispatch } = show([q])
    expect(w.text().replace(/\s+/g, ' ')).toContain('Is this the same printer? You saved Maple at 192.168.1.50. Muon3D Print also knows Maple · E5CA, at another address.')
    expect(dispatch).not.toHaveBeenCalled()
    const there = (over: object) => show([{ ...q, why: 'there', ...over }]).w.text().replace(/\s+/g, ' ')
    expect(there({ saved: { ...saved, name: 'fluidd' } })).toContain("Is this Maple · E5CA? You saved 192.168.1.50. An address can pass to another printer, and the one there now says it's Maple · E5CA.")
    expect(there({ saved: { ...saved, name: 'Maple', ownName: 'Workshop' }, why: 'named' })).toContain('You saved this printer as Workshop. It calls itself Maple · E5CA. Is it the same printer?')
    expect(there({ name: '' })).toContain("Is this your printer? You saved Maple at 192.168.1.50. An address can pass to another printer, and the one there now doesn't say its name.")
    expect(show([]).w.find('[data-tid="same-printer-question"]').exists()).toBe(false)
  })

  it('yes to a nickname keeps it', async () => {
    const { w, dispatch } = show([{ ...q, saved: { ...saved, name: 'Workshop' }, why: 'named' }])
    await w.find('[data-tid="same-printer-yes"]').trigger('click')
    expect(dispatch).toHaveBeenCalledWith('config/relocateInstance', { apiUrl: saved.apiUrl, sameAs: '', entry: expect.anything(), changes: { endpointId: 'aa', ownName: 'Workshop' } })
  })

  it('yes keeps the key with the entry, no keeps that it is another printer', async () => {
    const { w, dispatch } = show([q])
    await w.find('[data-tid="same-printer-yes"]').trigger('click')
    await w.find('[data-tid="same-printer-no"]').trigger('click')
    expect(dispatch.mock.calls).toEqual([
      ['config/relocateInstance', { apiUrl: saved.apiUrl, sameAs: '', entry: expect.anything(), changes: { endpointId: 'aa' } }],
      ['config/relocateInstance', { apiUrl: saved.apiUrl, sameAs: '', entry: expect.anything(), changes: { notSame: ['aa'] } }]
    ])
  })
})
