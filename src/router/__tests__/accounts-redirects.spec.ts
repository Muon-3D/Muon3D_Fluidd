import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import router from '@/router'
import { startCentralSignIn } from '@/services/muon-cloud/centralLogin'
import { ADMIN_URL, accountsEmailLinkUrl, accountsSectionRedirectUrl } from '@/services/account/links'

vi.mock('@/services/muon-cloud/centralLogin', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/muon-cloud/centralLogin')>()),
  startCentralSignIn: vi.fn(async () => {})
}))

// KAN-9664: Control keeps no sign-in or account pages of its own; each goes to accounts.muon3d.com.
type Guard = (to: unknown, from: unknown, next: (to?: unknown) => void) => unknown

function guardOf (path: string): Guard {
  return router.resolve(path).route.matched[0].beforeEnter as unknown as Guard
}

function atControl () {
  vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', '')
  vi.stubGlobal('location', { ...window.location, origin: 'https://control.muon3d.com', protocol: 'https:', hostname: 'control.muon3d.com', replace: vi.fn() })
}

describe('the pure redirect targets', () => {
  it('maps known account sections to the accounts host and everything else to /account', () => {
    expect(accountsSectionRedirectUrl('security')).toBe('https://accounts.muon3d.com/account/security')
    expect(accountsSectionRedirectUrl('Devices')).toBe('https://accounts.muon3d.com/account/sessions')
    expect(accountsSectionRedirectUrl()).toBe('https://accounts.muon3d.com/account')
    expect(accountsSectionRedirectUrl('nonsense')).toBe('https://accounts.muon3d.com/account')
    expect(accountsSectionRedirectUrl('constructor')).toBe('https://accounts.muon3d.com/account')
    expect(accountsSectionRedirectUrl('tokens')).toBe('https://accounts.muon3d.com/account')
  })

  it('puts the token in the fragment, never the query', () => {
    expect(accountsEmailLinkUrl('verify-email', 'a b&c')).toBe('https://accounts.muon3d.com/verify-email#token=a%20b%26c')
    expect(accountsEmailLinkUrl('reset-password', ['t1', 't2'])).toBe('https://accounts.muon3d.com/reset-password#token=t1')
    expect(accountsEmailLinkUrl('reset-password', undefined)).toBe('https://accounts.muon3d.com/reset-password')
    expect(accountsEmailLinkUrl('verify-email', 't1')).not.toContain('?')
  })
})

describe('the routes redirect on control.muon3d.com', () => {
  beforeEach(atControl)
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['/account/security', 'https://accounts.muon3d.com/account/security'],
    ['/account/unknown-section', 'https://accounts.muon3d.com/account'],
    ['/account', 'https://accounts.muon3d.com/account']
  ])('%s goes to %s', (path, target) => {
    const next = vi.fn()
    guardOf(path)(router.resolve(path).route, {}, next)
    expect(window.location.replace).toHaveBeenCalledWith(target)
    expect(next).toHaveBeenCalledWith(false)
  })

  // KAN-9756: every /account/* path and where it ends up. 'stays' means Control's own page: never a dead end on accounts.
  it.each([
    ['/account', 'https://accounts.muon3d.com/account'],
    ['/account/profile', 'https://accounts.muon3d.com/account/profile'],
    ['/account/security', 'https://accounts.muon3d.com/account/security'],
    ['/account/sessions', 'https://accounts.muon3d.com/account/sessions'],
    ['/account/apps', 'https://accounts.muon3d.com/account/apps'],
    ['/account/printers', 'https://accounts.muon3d.com/account/printers'],
    ['/account/privacy', 'https://accounts.muon3d.com/account/privacy'],
    ['/account/notifications', 'https://accounts.muon3d.com/account/notifications'],
    ['/account/tokens', 'stays'],
    ['/account/library', 'stays'],
    ['/account/plan', 'stays'],
    ['/account/appearance', 'stays']
  ])('%s -> %s', (path, target) => {
    const next = vi.fn()
    guardOf(path)(router.resolve(path).route, {}, next)
    if (target === 'stays') {
      expect(window.location.replace).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledWith()
    } else {
      expect(window.location.replace).toHaveBeenCalledWith(target)
      expect(next).toHaveBeenCalledWith(false)
    }
  })

  it.each([
    ['/account/verify-email?token=T1', 'https://accounts.muon3d.com/verify-email#token=T1'],
    ['/account/reset-password?token=T2', 'https://accounts.muon3d.com/reset-password#token=T2']
  ])('%s keeps the token in the fragment', (path, target) => {
    const next = vi.fn()
    guardOf(path)(router.resolve(path).route, {}, next)
    expect(window.location.replace).toHaveBeenCalledWith(target)
  })

  it('/admin goes to admin.muon3d.com', () => {
    const next = vi.fn()
    guardOf('/admin')(router.resolve('/admin').route, {}, next)
    expect(window.location.replace).toHaveBeenCalledWith(ADMIN_URL)
    expect(ADMIN_URL).toBe('https://admin.muon3d.com')
  })

  it('/sign-in with a continue follows it on the accounts host', async () => {
    const next = vi.fn()
    const path = '/sign-in?continue=%2Fauthorize%3Fclient_id%3Dx%26state%3Ds'
    await guardOf(path)(router.resolve(path).route, {}, next)
    expect(window.location.replace).toHaveBeenCalledWith('https://accounts.muon3d.com/authorize?client_id=x&state=s')
    expect(next).toHaveBeenCalledWith(false)
  })

  it('/sign-in ignores a continue that is not an /authorize path', async () => {
    const next = vi.fn()
    const path = '/sign-in?continue=%2F%2Fevil.example'
    await guardOf(path)(router.resolve(path).route, {}, next)
    expect(window.location.replace).not.toHaveBeenCalledWith(expect.stringContaining('evil'))
  })
})

describe('/sign-in keeps where the person was going (KAN-9757)', () => {
  beforeEach(atControl)
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.mocked(startCentralSignIn).mockClear()
  })

  async function signInWith (returnTo?: string) {
    const path = returnTo === undefined ? '/sign-in' : `/sign-in?returnTo=${encodeURIComponent(returnTo)}`
    const next = vi.fn()
    await guardOf(path)(router.resolve(path).route, {}, next)
    expect(next).toHaveBeenCalledWith(false)
    return vi.mocked(startCentralSignIn).mock.lastCall![0].returnTo
  }

  it('hands a same-origin path, query and fragment to the central sign-in', async () => {
    expect(await signInWith('/printers/p1?tab=files#top')).toBe('/printers/p1?tab=files#top')
  })

  it('falls back to / with no returnTo', async () => {
    expect(await signInWith()).toBe('/')
  })

  it.each(['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '%2F%2Fevil.com', '/a\u0001b'])('refuses %s', async (bad) => {
    expect(await signInWith(bad)).toBe('/')
  })
})

// KAN-9758: the off-switch and the host gate.
describe('VITE_CONTROL_ACCOUNTS_SIGNIN and the host decide whether to redirect', () => {
  const paths = ['/sign-in', '/account/security', '/account/tokens', '/account']
  function at (origin: string) {
    const url = new URL(origin)
    vi.stubGlobal('location', { ...window.location, origin, protocol: url.protocol, hostname: url.hostname, replace: vi.fn() })
  }
  async function visit (path: string) {
    const next = vi.fn()
    await guardOf(path)(router.resolve(path).route, {}, next)
    return next
  }
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.mocked(startCentralSignIn).mockClear()
  })

  it.each(paths)('%s stays in-app on control.muon3d.com with VITE_CONTROL_ACCOUNTS_SIGNIN=false', async (path) => {
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', 'false')
    at('https://control.muon3d.com')
    const next = await visit(path)
    expect(window.location.replace).not.toHaveBeenCalled()
    expect(startCentralSignIn).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledWith()
  })

  it.each(['', 'true'])('with VITE_CONTROL_ACCOUNTS_SIGNIN=%j on control.muon3d.com, sign-in goes central and /account/security redirects', async (flag) => {
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', flag)
    at('https://control.muon3d.com')
    expect(await visit('/sign-in')).toHaveBeenCalledWith(false)
    expect(startCentralSignIn).toHaveBeenCalledTimes(1)
    expect(await visit('/account/security')).toHaveBeenCalledWith(false)
    expect(window.location.replace).toHaveBeenCalledWith('https://accounts.muon3d.com/account/security')
  })

  it.each(['https://other.example.com', 'https://printer.local', 'http://localhost:5173'])('off the control host (%s) nothing redirects', async (origin) => {
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', '')
    at(origin)
    for (const path of paths) expect(await visit(path)).toHaveBeenCalledWith()
    expect(window.location.replace).not.toHaveBeenCalled()
    expect(startCentralSignIn).not.toHaveBeenCalled()
  })
})

describe('a printer\'s own Control is unchanged', () => {
  it.each(['/sign-in', '/account/security', '/account/verify-email?token=T', '/admin'])('%s opens its own page', (path) => {
    const next = vi.fn()
    guardOf(path)(router.resolve(path).route, {}, next)
    expect(next).toHaveBeenCalledWith()
  })
})
