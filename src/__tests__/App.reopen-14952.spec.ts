import { describe, expect, it, vi } from 'vitest'
import { holdStopKey } from '@/services/muon-setup/stop-key'
import App from '@/App.vue'
import { activationState } from '@/services/muon-cloud/activate'

const pages = vi.hoisted(() => ({ open: vi.fn(async () => {}) }))
vi.mock('@/services/printer-pages', async original => ({
  ...await original<object>(),
  openPrinterAt: pages.open,
  resolveSlug: () => ({})
}))

const { methods } = (App as any).options

describe('the network coming back after a failed open whose line is not to be shown', () => {
  it('opens the printer again and clears the line', () => {
    activationState.error = 'Could not connect to Walnut.'
    activationState.quietError = activationState.error
    methods.onNetworkReturned.call({ foreignPrinterRoute: true, $route: { params: { printer: 'walnut' } } })
    expect(pages.open).toHaveBeenCalledWith('walnut')
    expect(activationState.error).toBeNull()
    expect(activationState.quietError).toBeNull()
  })
})

it('KAN-15312: the printer under set-up reconnects on network return without a pending retry', () => {
  const close = holdStopKey({ active: true, overPage: true, stop: vi.fn() })
  const connect = vi.fn()
  try {
    const page = {
      connectedPrinterPage: true,
      $store: { state: { socket: { open: false } } },
      $socket: { connect, retryPending: false },
      reconnectPrinter: methods.reconnectPrinter
    }
    methods.onNetworkReturned.call(page)
    expect(connect).toHaveBeenCalledOnce()
    methods.onNetworkReturned.call({ ...page, connectedPrinterPage: false })
    expect(connect).toHaveBeenCalledOnce()
  } finally {
    close()
  }
})
