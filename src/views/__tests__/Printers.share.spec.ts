import { describe, expect, it, vi } from 'vitest'

const discovery = vi.hoisted(() => ({
  discoverPrinters: vi.fn(async () => {}),
  refreshCloudNearby: vi.fn(async () => {}),
  refreshKnownPrinters: vi.fn(async () => {}),
  refreshLanStatus: vi.fn(async () => {}),
  lanAddresses: vi.fn(() => []),
  lanFetch: vi.fn(),
  lanOpenLinks: vi.fn(() => []),
  pageIsSecure: vi.fn(() => true),
  discoveryState: { scanning: false, network: '', found: [], cloud: [], cloudChecked: false, finishedAt: 0, blockedByPage: false }
}))
vi.mock('@/services/muon-cloud/discovery', () => discovery)
const idle = vi.hoisted(() => ({ afterFirstPaint: vi.fn() }))
vi.mock('@/services/startup/idle', () => idle)
vi.mock('@/services/foreign-printers/live', () => ({
  liveForeign: { records: [], status: {} },
  loadForeign: vi.fn(async () => {}),
  connectAll: vi.fn(async () => {}),
  forget: vi.fn(async () => {})
}))
vi.mock('@/services/muon-ble/nearby', () => ({
  nearbyState: { printers: [], support: 'unsupported', radio: 'on' },
  startNearby: vi.fn(async () => {}),
  stopNearby: vi.fn(),
  lookNearby: vi.fn(),
  isPrinter: vi.fn(() => false)
}))

const { default: Printers } = await import('../Printers.vue')
const methods = (Printers as any).options.methods as Record<string, (this: any, ...args: any[]) => unknown>

describe('Printers: the sign-in dialog and a share started from a card (frame 2.7)', () => {
  const make = (account: unknown) => ({
    accountDialog: true,
    account,
    $refs: { shareFlow: { cancelSignIn: vi.fn() } }
  })

  it('closing the dialog without an account tells the share flow to stop waiting', () => {
    const vm = make(null)
    methods.onAccountDialog.call(vm, false)
    expect(vm.accountDialog).toBe(false)
    expect(vm.$refs.shareFlow.cancelSignIn).toHaveBeenCalledTimes(1)
  })

  it('closing it after a sign-in (an account is there) does not', () => {
    const vm = make({ id: 'a1' })
    methods.onAccountDialog.call(vm, false)
    expect(vm.$refs.shareFlow.cancelSignIn).not.toHaveBeenCalled()
  })

  it('opening it does not', () => {
    const vm = make(null)
    methods.onAccountDialog.call(vm, true)
    expect(vm.accountDialog).toBe(true)
    expect(vm.$refs.shareFlow.cancelSignIn).not.toHaveBeenCalled()
  })
})
