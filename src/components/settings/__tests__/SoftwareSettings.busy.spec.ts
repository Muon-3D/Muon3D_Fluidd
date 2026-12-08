import { describe, expect, it } from 'vitest'
import SoftwareSettings from '../SoftwareSettings.vue'

type Getter = { get: (this: unknown) => any }
const computed = (SoftwareSettings as unknown as { options: { computed: Record<string, Getter> } }).options.computed

// The pieces the getters read, as the state mixin gives them.
const ctx = (state: 'busy' | 'printing' | 'paused' | 'ready') => ({
  printerBusy: state !== 'ready',
  printerBusyOnly: state === 'busy',
  printerJobRunning: state === 'printing' || state === 'paused',
  printFile: null,
  commandControlAvailable: true,
  klippyConnected: true,
  active: false,
  available: true,
  installBlocked: 'x'
})

describe('Software settings, busy vs printing (KAN-9227)', () => {
  it('busy: Install now says the printer is busy, and there is no "after this print" path', () => {
    const c = ctx('busy')
    const [now, after] = computed.whenOptions.get.call(c)
    expect(now.why).toBe('Not while the printer is busy.')
    expect(after.why).toBe('Nothing is printing.')
    expect(computed.askBlocked.get.call(c)).toBe('x')
  })

  it.each(['printing', 'paused'] as const)('%s: "after this print" is the way, Install now says not while printing', (state) => {
    const c = ctx(state)
    const [now, after] = computed.whenOptions.get.call(c)
    expect(now.why).toBe('Not while printing.')
    expect(after.why).toBe('')
    expect(computed.askBlocked.get.call(c)).toBe('')
  })
})
