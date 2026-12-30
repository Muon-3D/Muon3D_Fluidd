import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BluetoothSetupDialog from '../BluetoothSetupDialog.vue'
import SetupStepCard from '@/components/muon-setup/SetupStepCard.vue'
import SetupOwnWifi from '@/components/muon-setup/SetupOwnWifi.vue'
import BluetoothCodeBoxes from '../BluetoothCodeBoxes.vue'
import type { BleSetupResult } from '@/services/muon-ble/setup'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { resetSetupState, setupState } from '@/services/muon-setup/state'
import messages from '@/locales/en.yaml'
import newState from '@/services/muon-setup/__tests__/fixtures/state.01-new.json'
import completeState from '@/services/muon-setup/__tests__/fixtures/state.08-complete-with-skips.json'

const WALNUT: NearbyPrinter = {
  deviceId: 'dev-walnut',
  device: {} as NearbyPrinter['device'],
  localName: 'walnut-8987',
  display: 'Walnut · 8987',
  endpointId: '3fa9c0de'.repeat(8),
  advert: null,
  heardAt: 1
}

/** The words themselves, as the person reads them. */
const said = (key: string, values: Record<string, unknown> = {}): string => {
  const text = key.split('.').reduce((node: any, part) => node?.[part], messages)
  return typeof text === 'string' ? text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? '')) : key
}

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** A session whose transport records every request, and a way to drop it. */
function session () {
  const requests: Array<{ path: string, method: string }> = []
  let drop: () => void = () => {}
  const closed = new Promise<void>(resolve => { drop = resolve })
  const close = vi.fn(async () => { drop() })
  const transport = {
    fetch: vi.fn(async (path: string, init?: RequestInit) => {
      requests.push({ path, method: init?.method ?? 'GET' })
      return new Response(JSON.stringify({ result: copy(newState) }), { status: 200 })
    })
  }
  const result: BleSetupResult = {
    ok: true,
    session: { printerId: WALNUT.endpointId!, pageId: '5e6f7a8b'.repeat(8), code: 'F6QTDH', transport, state: copy(newState) as any, close, closed }
  }
  return { result, requests, close, drop: () => drop() }
}

const flush = async (wrapper: { vm: { $nextTick: () => Promise<void> } }) => {
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
}

function mount (connector: () => Promise<BleSetupResult>, printer: NearbyPrinter = WALNUT, connectRequested = false) {
  return shallowMount(BluetoothSetupDialog, {
    propsData: { value: true, printer, connector, connectRequested },
    stubs: { SetupStepCard, BluetoothCodeBoxes, BluetoothSheet: { template: '<div><slot /></div>' } },
    mocks: { $t: (k: string, v?: Record<string, unknown>) => said(k, v) }
  })
}

// Its advertisement said set up, so the page shows the refusal itself (a chooser pick, with none, pairs at once).
const ADVERTISED: NearbyPrinter = { ...WALNUT, advert: { unclaimed: false } as any }

const tid = (wrapper: ReturnType<typeof mount>, id: string) => wrapper.find(`[data-tid="${id}"]`)

beforeEach(() => resetSetupState())
afterEach(() => { vi.restoreAllMocks() })

describe('setup over Bluetooth from the hosted page', () => {
  it('connects, then shows the code grouped as the printer shows it', async () => {
    const s = session()
    const wrapper = mount(async () => s.result)
    expect(tid(wrapper, 'setup-ble-connecting').text()).toContain('Find your printer')
    await flush(wrapper)
    expect(tid(wrapper, 'setup-ble-compare').exists()).toBe(true)
    expect(tid(wrapper, 'ble-sas').text()).toBe('Does it show F6Q TDH?')
    expect(tid(wrapper, 'ble-sas').attributes('aria-label')).toBe('F 6 Q T D H')
    wrapper.destroy()
  })

  it('sends nothing but reads of the setup state before the person says the codes match', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const s = session()
      const wrapper = mount(async () => s.result)
      await flush(wrapper)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(s.requests.length).toBeGreaterThanOrEqual(4)
      expect(s.requests.every(r => r.method === 'GET' && r.path === '/server/muon/setup')).toBe(true)
      wrapper.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('goes on to the steps over the same connection when they match', async () => {
    const s = session()
    const wrapper = mount(async () => s.result)
    await flush(wrapper)
    await (wrapper.vm as any).theyMatch()
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'setup-ble-steps').exists()).toBe(true)
    expect(s.close).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it("hangs up when they don't match, and offers the printer's own Wi-Fi", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const s = session()
      const wrapper = mount(async () => s.result)
      await flush(wrapper)
      const reads = s.requests.length
      await (wrapper.vm as any).theyDiffer()
      await wrapper.vm.$nextTick()
      expect(s.close).toHaveBeenCalled()
      expect(tid(wrapper, 'setup-ble-mismatch').text()).toContain("That wasn't your printer")
      await vi.advanceTimersByTimeAsync(2500)
      // Nothing more after hanging up.
      expect(s.requests.length).toBe(reads)
      ;(wrapper.vm as any).phase = 'hotspot'
      await wrapper.vm.$nextTick()
      // Its words are held in NewPrinter.spec.ts and in BluetoothSetup-new-printer.spec.ts.
      expect(tid(wrapper, 'setup-ble-hotspot').findComponent(SetupOwnWifi).props()).toMatchObject({ name: 'Walnut', hint: 'walnut-8987' })
      wrapper.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['unreachable', "Couldn't reach Walnut", true],
    ['busy', 'Walnut is connected to another device', true],
    ['dropped', 'The Bluetooth connection to Walnut dropped', true],
    ['not-ready', "Walnut isn't ready yet", true],
    ['set-up', 'Walnut is set up already', false],
    ['unsupported', "can't set printers up over Bluetooth yet", false]
  ] as const)('says why a session did not start: %s', async (reason, title, canRetry) => {
    const wrapper = mount(async () => ({ ok: false, reason, message: '' }), ADVERTISED)
    await flush(wrapper)
    expect(tid(wrapper, 'setup-ble-failed').text()).toContain(title)
    expect(tid(wrapper, 'ble-retry').exists()).toBe(canRetry)
    expect(tid(wrapper, 'ble-use-wifi').exists()).toBe(reason !== 'set-up')
  })

  it('offers to pair with a printer that is set up already, and hands it over (signed in or not)', async () => {
    const wrapper = mount(async () => ({ ok: false, reason: 'set-up', message: '' }), ADVERTISED)
    await flush(wrapper)
    const pair = tid(wrapper, 'ble-pair-instead')
    expect(pair.exists()).toBe(true)
    expect(pair.text()).toContain('Pair over Bluetooth')
    await (wrapper.vm as any).pairInstead()
    expect(wrapper.emitted('pair')?.[0]).toEqual([ADVERTISED])
    expect(wrapper.emitted('input')?.[0]).toEqual([false])
  })

  it('pairs at once when a chooser pick (no advertisement) turns out to be set up (KAN-4828)', async () => {
    const wrapper = mount(async () => ({ ok: false, reason: 'set-up', message: '' }))
    await flush(wrapper)
    expect(tid(wrapper, 'setup-ble-failed').exists()).toBe(false)
    expect(wrapper.emitted('pair')?.[0]).toEqual([WALNUT])
    expect(wrapper.emitted('input')?.[0]).toEqual([false])
  })

  it.each([true, false])('keeps Connect across a late advertisement only for the same identity (%s)', async same => {
    const printer = { ...WALNUT }
    const wrapper = mount(async () => {
      printer.advert = ADVERTISED.advert
      if (!same) printer.endpointId = 'abcd'.repeat(16)
      return { ok: false, reason: 'set-up', message: '' }
    }, printer, true)
    await flush(wrapper)
    expect(!!wrapper.emitted('pair')).toBe(same)
    wrapper.destroy()
  })

  it('offers no pairing when the printer is not set up, or its id is unknown', async () => {
    const unreachable = mount(async () => ({ ok: false, reason: 'unreachable', message: '' }))
    await flush(unreachable)
    expect(tid(unreachable, 'ble-pair-instead').exists()).toBe(false)
    const noId = shallowMount(BluetoothSetupDialog, {
      propsData: { value: true, printer: { ...WALNUT, endpointId: null }, connector: async () => ({ ok: false, reason: 'set-up', message: '' }) },
      stubs: { SetupStepCard, BluetoothCodeBoxes, BluetoothSheet: { template: '<div><slot /></div>' } },
      mocks: { $t: (k: string) => k }
    })
    await flush(noId)
    expect(tid(noId as any, 'ble-pair-instead').exists()).toBe(false)
  })

  it('tries again with a new connection', async () => {
    const connector = vi.fn(async (): Promise<BleSetupResult> => ({ ok: false, reason: 'unreachable', message: '' }))
    const wrapper = mount(connector)
    await flush(wrapper)
    await (wrapper.vm as any).connect()
    expect(connector).toHaveBeenCalledTimes(2)
  })

  it('says the connection dropped mid-setup, unless setup completed (muon-link hangs up then)', async () => {
    const s = session()
    const wrapper = mount(async () => s.result)
    await flush(wrapper)
    await (wrapper.vm as any).theyMatch()
    s.drop()
    await flush(wrapper)
    expect(tid(wrapper, 'setup-ble-lost').exists()).toBe(true)

    const done = session()
    const again = mount(async () => done.result)
    await flush(again)
    await (again.vm as any).theyMatch()
    setupState.state = copy(completeState) as any
    done.drop()
    await flush(again)
    expect(tid(again, 'setup-ble-steps').exists()).toBe(true)
    wrapper.destroy()
    again.destroy()
  })

  it('never says lost while the printer state is pending or unknown (KAN-1504): redials, then takes the unreachable path', async () => {
    vi.useFakeTimers()
    try {
      const sessions: Array<ReturnType<typeof session>> = []
      const connector = vi.fn(async (): Promise<BleSetupResult> => {
        const s = session()
        s.result.ok && ((s.result.session as any).state = { ...copy(newState), state: 'unknown' })
        ;(s.result as any).session.transport.fetch = vi.fn(async () => new Response(JSON.stringify({ result: { state: 'unknown' } }), { status: 200 }))
        sessions.push(s)
        return s.result
      })
      const wrapper = mount(connector)
      await vi.advanceTimersByTimeAsync(0)
      await (wrapper.vm as any).theyMatch()
      sessions[0].drop()
      await vi.advanceTimersByTimeAsync(0)
      expect(tid(wrapper, 'setup-ble-lost').exists()).toBe(false)
      expect(connector).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2000)
      expect(connector).toHaveBeenCalledTimes(2)
      expect(tid(wrapper, 'setup-ble-lost').exists()).toBe(false)
      // It keeps dropping while still undecided: never lost, and in the end the ordinary failure.
      for (let i = 0; i < 20 && tid(wrapper, 'setup-ble-failed').exists() === false; i++) {
        sessions[sessions.length - 1].drop()
        await vi.advanceTimersByTimeAsync(0)
        expect(tid(wrapper, 'setup-ble-lost').exists()).toBe(false)
        await vi.advanceTimersByTimeAsync(5000)
        await vi.advanceTimersByTimeAsync(0)
      }
      sessions[sessions.length - 1].drop()
      await vi.advanceTimersByTimeAsync(0)
      expect(tid(wrapper, 'setup-ble-lost').exists()).toBe(false)
      expect(tid(wrapper, 'setup-ble-failed').exists()).toBe(true)
      wrapper.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps redialling for 11 minutes while pending, never failing early; closing the dialog aborts the connect', async () => {
    vi.useFakeTimers()
    try {
      const signals: AbortSignal[] = []
      const sessions: Array<ReturnType<typeof session>> = []
      const connector = vi.fn(async (_printer: unknown, opts?: { signal?: AbortSignal }): Promise<BleSetupResult> => {
        if (opts?.signal) signals.push(opts.signal)
        const s = session()
        ;(s.result as any).session.state = { ...copy(newState), state: 'pending' }
        ;(s.result as any).session.transport.fetch = vi.fn(async () => new Response(JSON.stringify({ result: { state: 'pending' } }), { status: 200 }))
        sessions.push(s)
        return s.result
      })
      const wrapper = mount(connector as never)
      await vi.advanceTimersByTimeAsync(0)
      await (wrapper.vm as any).theyMatch()
      for (let t = 0; t < 11 * 60; t += 5) {
        sessions[sessions.length - 1].drop()
        await vi.advanceTimersByTimeAsync(5000)
        expect(tid(wrapper, 'setup-ble-lost').exists()).toBe(false)
        expect(tid(wrapper, 'setup-ble-failed').exists()).toBe(false)
      }
      expect(connector.mock.calls.length).toBeGreaterThan(10)
      // Closing the dialog aborts the attempt in hand, so a waiting connect releases the link.
      const last = signals[signals.length - 1]
      expect(last.aborted).toBe(false)
      wrapper.destroy()
      expect(last.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows "Preparing the printer" while the printer is pending, and keeps the cap clock across redials', async () => {
    const seen: Array<{ from: number | null, pending: boolean }> = []
    const connector = vi.fn(async (_printer: unknown, opts?: { settle?: { from: number | null, pending: boolean } }): Promise<BleSetupResult> => {
      const settle = opts!.settle!
      seen.push(settle)
      settle.from ??= 1234
      settle.pending = true
      return new Promise<BleSetupResult>(() => {})
    })
    const wrapper = mount(connector as never)
    await flush(wrapper)
    expect(tid(wrapper, 'setup-ble-connecting').text()).toContain('Preparing the printer')
    expect(tid(wrapper, 'setup-ble-connecting').text()).not.toContain('Find your printer')
    // A person's own "try again" starts a fresh clock.
    ;(wrapper.vm as any).connect()
    await flush(wrapper)
    expect(seen).toHaveLength(2)
    expect(seen[1]).not.toBe(seen[0])
    // A redial keeps the one in hand.
    const before = (wrapper.vm as any).settle
    ;(wrapper.vm as any).connect(true)
    await flush(wrapper)
    expect((wrapper.vm as any).settle).toBe(before)
    wrapper.destroy()
  })

  it('says the printer is restarting, not that the link dropped, when it goes during an install', async () => {
    const s = session()
    const wrapper = mount(async () => s.result)
    await flush(wrapper)
    await (wrapper.vm as any).theyMatch()
    await wrapper.vm.$nextTick()
    wrapper.findComponent({ name: 'SetupWifiSteps' }).vm.$emit('installing')
    s.drop()
    await flush(wrapper)
    const lost = tid(wrapper, 'setup-ble-lost')
    expect(lost.text()).toContain('restarting to finish its update')
    expect(lost.text()).not.toContain('connection to')
    expect(lost.text()).not.toContain('Try again')
    wrapper.destroy()
  })

  it('hangs up when the dialog closes', async () => {
    const s = session()
    const wrapper = mount(async () => s.result)
    await flush(wrapper)
    await wrapper.setProps({ value: false })
    await flush(wrapper)
    expect(s.close).toHaveBeenCalled()
  })
})

describe('setup over Bluetooth as the Bluetooth sheet', () => {
  it('is step 1 while finding and checking, 2 in setup, 3 once set up', async () => {
    const s = session()
    const wrapper = mount(async () => s.result)
    const vm = wrapper.vm as unknown as { step: number, phase: string, theyMatch: () => void, useOtherWay: () => Promise<void> }
    expect(vm.step).toBe(1)
    await flush(wrapper)
    expect(vm.phase).toBe('compare')
    expect(vm.step).toBe(1)
    vm.theyMatch()
    expect(vm.step).toBe(2)
    setupState.state = { ...(setupState.state as object), state: 'complete' } as never
    expect(vm.step).toBe(3)
    wrapper.destroy()
  })

  it('offers the network or a code instead while it connects, and hangs up first', async () => {
    const s = session()
    let answer: (r: BleSetupResult) => void = () => {}
    const wrapper = mount(() => new Promise(resolve => { answer = resolve }))
    await flush(wrapper)
    expect(tid(wrapper, 'ble-use-other').exists()).toBe(true)
    await (wrapper.vm as unknown as { useOtherWay: () => Promise<void> }).useOtherWay()
    await flush(wrapper)
    expect(tid(wrapper, 'setup-ble-hotspot').exists()).toBe(true)
    answer(s.result)
    await flush(wrapper)
    expect(tid(wrapper, 'setup-ble-hotspot').exists()).toBe(true)
    expect(s.close).toHaveBeenCalled()
    wrapper.destroy()
  })
})
