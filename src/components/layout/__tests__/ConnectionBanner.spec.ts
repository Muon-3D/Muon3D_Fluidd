import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import ConnectionBanner from '../ConnectionBanner.vue'
import { activationState } from '@/services/muon-cloud/activate'

const known = vi.hoisted(() => vi.fn())
vi.mock('@/services/control/stop-ways', () => ({ knownPrinter: known }))
vi.mock('@/services/muon-cloud/activate', () => ({ activationState: { mismatch: null, error: null } }))
vi.mock('@/mixins/reconnect', async () => {
  const { Vue, Component } = await import('vue-property-decorator')
  return { default: Component(class extends Vue { printerName = 'Boxwood'; socketConnecting = false; retryPending = false; retryInMs: number | null = null }) }
})

// KAN-13215: a page that has stopped trying says why, and the way on that works.
describe('the connection has ended because another printer has the address', () => {
  afterEach(() => { Object.assign(activationState, { mismatch: null, error: null }) })
  const text = () => shallowMount(ConnectionBanner, { propsData: { kind: 'reconnecting' } }).text()
  const answered = (isKnown: boolean) => {
    known.mockReturnValue(isKnown)
    Object.assign(activationState, { mismatch: { wanted: 'old', foundId: 'new', foundName: 'Wellie', host: '10.0.0.5' }, error: 'Wellie answered instead of Boxwood.' })
  }

  it('a printer known here: where to find it', () => {
    answered(true)
    expect(text()).toContain('Wellie answered instead of Boxwood. Wellie is under All printers.')
  })

  it('one nobody here knows: perhaps this one, installed afresh', () => {
    answered(false)
    expect(text()).toContain('Wellie answered instead of Boxwood. If Boxwood was installed afresh, reload this page.')
  })

  it('for any other drop the words are as ever', () => {
    expect(text()).toContain('Not trying. The page keeps its last view.')
  })
})
