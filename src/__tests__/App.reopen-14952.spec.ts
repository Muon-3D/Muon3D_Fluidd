import { describe, expect, it, vi } from 'vitest'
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
