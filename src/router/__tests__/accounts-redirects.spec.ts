import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import router from '@/router'
import { ADMIN_URL, accountsEmailLinkUrl, accountsSectionRedirectUrl } from '@/services/account/links'
import * as centralLogin from '@/services/muon-cloud/centralLogin'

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
    expect(accountsSectionRedirectUrl('tokens')).toBe('https://accounts.muon3d.com/account/tokens')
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
    ['/account/tokens', 'https://accounts.muon3d.com/account/tokens'],
    ['/account/library', 'stays'],
    ['/account/plan', 'stays'],
    ['/account/appearance', 'stays']
  ])('%s -> %s', (path, target) => {
    const next = vi.fn()
    guardOf(path)(router.resolve(path).route, {}, next)
    if (target === 'stays') {
      expect(window.location.replace).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ path: path.replace('/account/', '/settings/') }))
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

describe('a printer\'s own Control is unchanged', () => {
  it.each(['/sign-in', '/account/verify-email?token=T', '/admin'])('%s opens its own page', (path) => {
    const next = vi.fn()
    guardOf(path)(router.resolve(path).route, {}, next)
    expect(next).toHaveBeenCalledWith()
  })
})

describe('the sign-in return target on control.muon3d.com', () => {
  beforeEach(atControl)
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['/sign-in?returnTo=%2Fprinters%2Fabc', '/printers/abc'],
    ['/sign-in?returnTo=%2Fprinters%2Fabc%3Ftab%3Djobs%23queue', '/printers/abc?tab=jobs#queue'],
    ...[
      '//evil.example',
      'https://evil.example',
      '/sign-in?returnTo=/x',
      '\\evil',
      '/callback',
      '/auth/callback?code=old',
      '/printers/../SIGN-IN',
      '/authorize?client_id=x'
    ].map(value => [`/sign-in?returnTo=${encodeURIComponent(value)}`, '/']),
    ['/sign-in?returnTo=%2Ffirst&returnTo=%2Fsecond', '/'],
    ['/sign-in', '/']
  ])('%s passes %s to central sign-in', async (path, returnTo) => {
    const start = vi.spyOn(centralLogin, 'startCentralSignIn').mockResolvedValue()
    const next = vi.fn()
    await guardOf(path)(router.resolve(path).route, {}, next)
    expect(start).toHaveBeenCalledWith({ silent: false, returnTo })
    expect(next).toHaveBeenCalledWith(false)
  })
})

describe('the accounts sign-in off-switch on control.muon3d.com', () => {
  beforeEach(() => {
    atControl()
    vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', 'false')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['/sign-in', 'Sign in'],
    ['/admin', 'Admin']
  ])('%s opens its own page', async (path, name) => {
    const next = vi.fn()
    const { route } = router.resolve(path)
    await guardOf(path)(route, {}, next)
    expect(route.name).toBe(name)
    expect(next).toHaveBeenCalledWith()
    expect(window.location.replace).not.toHaveBeenCalled()
  })
})
