import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The cloud-only Help routes (KAN-8157) exist only behind VITE_CONTROL_HELP.
 * The router reads the flag when it is built, so each case loads it afresh.
 */
async function loadRouter (helpFlag: string) {
  vi.resetModules()
  vi.unstubAllEnvs()
  vi.stubEnv('VITE_CONTROL_HELP', helpFlag)
  // The test origin counts as the Help e2e origin, so "true" turns Help on
  // exactly as the help Playwright suite runs it.
  vi.stubEnv('VITE_CONTROL_E2E_ORIGIN', window.location.origin)
  const flags = await import('@/services/flags')
  const router = (await import('@/router')).default
  return { flags, router }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('Help routes with the flag off', () => {
  it.each(['/help', '/help/assistant', '/help/warranty/new'])(
    '%s is the catch-all 404, exactly as on develop',
    async (path) => {
      const { flags, router } = await loadRouter('')
      expect(flags.helpEnabled()).toBe(false)

      const route = router.resolve(path).route
      const unknown = router.resolve('/unknown').route
      expect(unknown.name).toBe('404')
      expect(route.name).toBe(unknown.name)
      expect(route.matched[0].path).toBe('*')
      expect(route.matched[0].components.default).toBe(unknown.matched[0].components.default)
    }
  )

  it('stays off for anything but exactly "true"', async () => {
    for (const value of ['false', 'TRUE']) {
      const { flags, router } = await loadRouter(value)
      expect(flags.helpEnabled()).toBe(false)
      expect(router.resolve('/help').route.name).toBe('404')
    }
  })
})

describe('Help routes with the flag on', () => {
  it.each([
    ['/help', 'HelpHome'],
    ['/help/assistant', 'HelpAssistant'],
    ['/help/warranty/new', 'WarrantyNew'],
    ['/help/warranty/W-AB12C', 'WarrantyClaim'],
    ['/help/printer', 'HelpTriage'],
    ['/help/printer/jams', 'HelpTriageTopic'],
    ['/help/printer/jams/clear-it', 'HelpFix'],
    ['/help/no-such-page', 'HelpNotFound'],
    ['/help/printer/jams/clear-it/extra', 'HelpNotFound']
  ])('%s is %s: lazy, with no printer chrome', async (path, name) => {
    const { flags, router } = await loadRouter('true')
    expect(flags.helpEnabled()).toBe(true)

    const route = router.resolve(path).route
    expect(route.name).toBe(name)
    expect(route.matched[0].meta.printerIndependent).toBe(true)
    const component = route.matched[0].components.default as { cid?: number }
    expect(typeof component).toBe('function')
    expect(component.cid).toBeUndefined()
  })
})
