import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import { setPageWaitsSource } from '@/router/printerSlugSource'

// Printer Hazel is open; the page may be printer Oak's (KAN-13817).
vi.mock('@/services/control/emergency-stop', async original => ({
  ...(await original<object>()),
  openPrinter: () => ({ id: null, apiUrl: '', name: 'Oak', store: null })
}))

const at = (printer: string) => ({ name: 'Overview', path: `/${printer}`, params: { printer }, meta: {} })
const store = { state: { config: { apiUrl: 'http://hazel.local' } }, getters: { 'config/getDisplayName': 'Hazel' } }

afterEach(() => { setPageWaitsSource(() => null) })

describe("the tab's title", () => {
  const title = (route: ReturnType<typeof at>) => (App as any).options.computed.pageTitle.get.call({
    $route: route, $store: store, managedConsoleRoute: false, foreignPrinterRoute: false
  })

  it('names the open printer on its own page', () => {
    setPageWaitsSource(() => null)
    expect(title(at('hazel'))).toMatch(/^Hazel( ·|$)/)
  })

  it("names the page's printer on another printer's page", () => {
    setPageWaitsSource(() => 'Oak')
    expect(title(at('oak'))).toMatch(/^Oak( ·|$)/)
    expect(title(at('oak'))).not.toContain('Hazel')
  })
})
