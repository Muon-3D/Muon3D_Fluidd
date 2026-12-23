import { LNA_PREPROMPT } from '@/services/muon-cloud/direct-address'
import { LAN_BLOCKED_WHY, LAN_UNANSWERED_WHY } from '../text'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { emptyLine, foundAnything, newScanState, OFFLINE_WHY, progressLine, runScan, type ScanDeps } from '../scan'
import type { CloudNearbyPrinter } from '@/services/muon-cloud/discovery'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'

const SLOE = 'abcdefghijklmnopqrst.muonlan.net'
const ALDER = 'bcdefghijklmnopqrstu.muonlan.net'

function near (id: string, name: string, addrs: string[] = ['192.168.1.20']): CloudNearbyPrinter {
  return { printerId: id, name, model: 'M1', linked: true, localAddrs: addrs }
}

const heard = { deviceId: 'd1', localName: 'muon-hazel-1111', display: 'Hazel · 1111' } as NearbyPrinter

function deps (over: Partial<ScanDeps> = {}): ScanDeps {
  return {
    accountPrinters: async () => [],
    nearby: async () => [],
    reach: async () => false,
    bluetooth: null,
    bluetoothUnavailable: 'no bt',
    pageHost: 'control.muon3d.com',
    ...over
  }
}

describe('runScan', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('starts Bluetooth before any await, so the click is still the gesture', () => {
    const bluetooth = vi.fn(async () => heard)
    runScan(deps({ bluetooth })).catch(() => {})
    expect(bluetooth).toHaveBeenCalledTimes(1)
  })

  it('runs the cloud reads, the probes and Bluetooth at the same time', async () => {
    const started: string[] = []
    const never = () => new Promise<never>(() => {})
    const st = newScanState()
    runScan(deps({
      accountPrinters: async () => { started.push('account'); return [{ id: 'p1', name: 'Sloe', secure_name: SLOE }, { id: 'p2', name: 'Alder', secure_name: ALDER }] },
      nearby: async () => { started.push('nearby'); return [] },
      reach: name => { started.push(`probe ${name}`); return never() },
      bluetooth: () => { started.push('bluetooth'); return never() }
    }), st).catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(started).toEqual(['bluetooth', 'account', 'nearby', `probe ${SLOE}`, `probe ${ALDER}`])
    expect(progressLine(st)).toBe('Scanning: checking your printers on this network… searching Bluetooth…')
  })

  it('mixes: one secure, one only beside this browser, one over Bluetooth', async () => {
    const st = await runScan(deps({
      accountPrinters: async () => [{ id: 'p1', name: 'Sloe', secure_name: SLOE }, { id: 'p2', name: 'Alder', secure_name: ALDER }],
      nearby: async () => [near('p1', 'Sloe b26d'), near('p2', 'Alder 6601'), near('p3', 'Walnut 8987', ['192.168.1.30'])],
      reach: async name => name === SLOE,
      bluetooth: async () => heard
    }))
    expect(st.phase).toBe('done')
    expect(st.secure.map(p => [p.name, p.url])).toEqual([['Sloe', `https://${SLOE}/`]])
    // Alder did not answer securely and Walnut has no secure name: neither is offered by an address of its own.
    expect(st.local).toEqual([])
    expect(st.heard).toBe(heard)
    expect(foundAnything(st)).toBe(true)
  })

  it('a printer that answers securely is not also listed as .local', async () => {
    const st = await runScan(deps({
      accountPrinters: async () => [{ id: 'P1', name: 'Sloe', secure_name: SLOE }],
      nearby: async () => [near('p1', 'Sloe b26d')],
      reach: async () => true
    }))
    expect(st.secure).toHaveLength(1)
    expect(st.local).toEqual([])
  })

  it('probes only names under our zone', async () => {
    const reach = vi.fn(async () => true)
    const st = await runScan(deps({
      accountPrinters: async () => [
        { id: 'p1', name: 'Evil', secure_name: 'abcdefghijklmnopqrst.example.com' },
        { id: 'p2', name: 'Odd', secure_name: 'evil.com/#.muonlan.net' },
        { id: 'p3', name: 'None', secure_name: null }
      ],
      reach
    }))
    expect(reach).not.toHaveBeenCalled()
    expect(st.secure).toEqual([])
  })

  describe('a nearby printer own secure name (KAN-5459)', () => {
    const withName = (id: string, name: string, secureName?: string | null) => ({ ...near(id, name), secureName })

    it('one that answers is secure, with no account at all', async () => {
      const reach = vi.fn(async (n: string) => n === SLOE)
      const st = await runScan(deps({ nearby: async () => [withName('p1', 'Sloe b26d', SLOE)], reach }))
      expect(reach).toHaveBeenCalledWith(SLOE)
      expect(st.secure.map(p => [p.name, p.url])).toEqual([['Sloe b26d', `https://${SLOE}/`]])
      expect(st.local).toEqual([])
    })

    it('one that does not answer is not offered by any address', async () => {
      const st = await runScan(deps({ nearby: async () => [withName('p1', 'Sloe b26d', SLOE)], reach: async () => false }))
      expect(st.secure).toEqual([])
      expect(st.local).toEqual([])
    })

    it('none at all (an older console, or no certificate): the old behaviour, nothing probed', async () => {
      const reach = vi.fn(async () => true)
      const st = await runScan(deps({ nearby: async () => [withName('p1', 'Sloe b26d'), withName('p2', 'Alder 6601', null)], reach }))
      expect(reach).not.toHaveBeenCalled()
      expect(st.secure).toEqual([])
      expect(st.local).toEqual([])
    })

    it('probes only names under our zone', async () => {
      const reach = vi.fn(async () => true)
      const st = await runScan(deps({
        nearby: async () => [withName('p1', 'Evil', 'abcdefghijklmnopqrst.example.com'), withName('p2', 'Odd', 'evil.com/#.muonlan.net')],
        reach
      }))
      expect(reach).not.toHaveBeenCalled()
      expect(st.secure).toEqual([])
    })

    it('the same name from the account and the nearby list is probed and listed once', async () => {
      const reach = vi.fn(async () => true)
      const st = await runScan(deps({
        accountPrinters: async () => [{ id: 'p1', name: 'Sloe', secure_name: SLOE }],
        nearby: async () => [withName('p1', 'Sloe b26d', SLOE)],
        reach
      }))
      expect(reach).toHaveBeenCalledTimes(1)
      expect(st.secure).toHaveLength(1)
      expect(st.local).toEqual([])
    })
  })

  it('does not wait on a probe that never answers', async () => {
    const run = runScan(deps({
      accountPrinters: async () => [{ id: 'p1', name: 'Sloe', secure_name: SLOE }, { id: 'p2', name: 'Alder', secure_name: ALDER }],
      reach: name => name === SLOE ? Promise.resolve(true) : new Promise<never>(() => {}),
      timeoutMs: 2000
    }))
    await vi.advanceTimersByTimeAsync(2001)
    const st = await run
    expect(st.phase).toBe('done')
    expect(st.secure.map(p => p.name)).toEqual(['Sloe'])
  })

  it('a console that never answers is skipped with the reason, after the time limit', async () => {
    const hang = () => new Promise<never>(() => {})
    const run = runScan(deps({ accountPrinters: hang, nearby: hang, bluetooth: async () => heard, timeoutMs: 1000 }))
    await vi.advanceTimersByTimeAsync(1001)
    const st = await run
    expect(st.cloud).toBe('skipped')
    expect(st.cloudWhy).toBe(OFFLINE_WHY)
    expect(st.heard).toBe(heard)
  })

  it('offline: Bluetooth only, with why the cloud part was skipped', async () => {
    const down = async () => { throw new TypeError('Failed to fetch') }
    const st = await runScan(deps({ accountPrinters: down, nearby: down, bluetooth: async () => heard }))
    expect(st.cloud).toBe('skipped')
    expect(st.heard).toBe(heard)
    expect(st.secure).toEqual([])
  })

  it('one cloud read failing keeps the other', async () => {
    const st = await runScan(deps({
      accountPrinters: async () => { throw new Error('401') },
      nearby: async () => [near('p3', 'Walnut 8987')]
    }))
    expect(st.cloud).toBe('done')
    expect(st.local).toEqual([])
  })

  it('says why Bluetooth was skipped', async () => {
    const st = await runScan(deps({ bluetooth: null, bluetoothUnavailable: 'This browser can\'t use Bluetooth.' }))
    expect(st.bluetooth).toBe('skipped')
    expect(st.bluetoothWhy).toBe('This browser can\'t use Bluetooth.')
  })

  it('a closed chooser is no result, and the empty line says what was tried', async () => {
    const st = await runScan(deps({ bluetooth: async () => null }))
    expect(st.heard).toBeNull()
    expect(foundAnything(st)).toBe(false)
    expect(emptyLine(st)).toBe("No printers found. Tried: your printers' secure addresses, the Muon3D list of printers on this network, Bluetooth.")
  })

  it('a renamed printer with no address from the console is not offered (no name to guess)', async () => {
    const st = await runScan(deps({ nearby: async () => [near('p9', 'Living Room', [])] }))
    expect(st.local).toEqual([])
  })
})

describe('the browser\u2019s local network question (KAN-12812)', () => {
  const beside = [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName: null, wt: { port: 7128, cert_hashes: ['h'] } }]
  const scan = async (answers: string[], reached = false) => {
    const st = newScanState()
    let during: string | null = null
    await runScan(deps({
      nearby: async () => beside as never,
      permission: async () => answers.shift() as string,
      reachLan: async () => { during = st.lanWhy; return reached }
    }), st)
    return { during, after: st.lanWhy }
  }

  it('is explained before the dial, and a dismissed one is said', async () => {
    const { during, after } = await scan(['prompt', 'prompt'])
    expect(during).toBe(LNA_PREPROMPT)
    expect(after).toBe(LAN_UNANSWERED_WHY)
  })

  it('says a refusal, and nothing once allowed', async () => {
    expect((await scan(['prompt', 'denied'])).after).toBe(LAN_BLOCKED_WHY)
    expect((await scan(['prompt', 'granted'], true)).after).toBeNull()
    expect((await scan(['granted'], true)).during).toBeNull()
  })
})

it('explains the question before the first probe, the secure name\u2019s included (KAN-12812)', async () => {
  const st = newScanState()
  let during: string | null = null
  await runScan(deps({
    nearby: async () => [{ printerId: 'p1', name: 'Elm', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName: 'abcdefghijklmnopqrst.muonlan.net' }] as never,
    permission: async () => 'prompt',
    reach: async () => { during = st.lanWhy; return false }
  }), st)
  expect(during).toBe(LNA_PREPROMPT)
})
