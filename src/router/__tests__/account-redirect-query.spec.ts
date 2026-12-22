import { afterEach, describe, expect, it, vi } from 'vitest'
import router from '@/router'
import * as accountsMod from '@/services/muon-cloud/accounts'
import { carriedQueryAndHash, withQueryAndHash } from '@/services/account/redirect-suffix'

type Guard = (to: unknown, from: unknown, next: (to?: unknown) => void) => void

/** Opens `url` as a browser load would (window.location is the URL) and returns where the cut-over sent it. */
function openCutOver (url: string): { replaced: string | null, next: ReturnType<typeof vi.fn> } {
  const loc = new URL(url, 'https://control.muon3d.com')
  const replace = vi.fn()
  vi.stubGlobal('location', Object.assign(loc, { replace }))
  const route = router.resolve(loc.pathname + loc.search + loc.hash).route
  const guard = route.matched[0].beforeEnter as unknown as Guard
  const next = vi.fn()
  guard(route, {}, next)
  return { replaced: replace.mock.calls.length ? replace.mock.calls[0][0] : null, next }
}

describe('the /account/* cut-over redirect keeps the query and the hash (KAN-9488)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('lands a data-export email link on the accounts host with its token intact', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    const { replaced, next } = openCutOver('/account/privacy?export=exp_AbC-123_xyz')
    expect(replaced).toBe('https://accounts.muon3d.com/account/privacy?export=exp_AbC-123_xyz')
    expect(next).toHaveBeenCalledWith(false)
  })

  it('keeps a token with encoded characters exactly as sent, without double-encoding', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    const { replaced } = openCutOver('/account/privacy?export=a%2Bb%3D%3D%2Fc&x=1')
    expect(replaced).toBe('https://accounts.muon3d.com/account/privacy?export=a%2Bb%3D%3D%2Fc&x=1')
    expect(replaced).not.toContain('%25')
  })

  it('keeps ?return=, an encoded URL, and a hash on /account', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    const ret = encodeURIComponent('/boxwood-367a/files?dir=a b')
    const { replaced } = openCutOver(`/account?return=${ret}#top`)
    expect(replaced).toBe(`https://accounts.muon3d.com/account?return=${ret}#top`)
  })

  it('keeps the section\'s own hash when the link has none, and the link\'s hash when it has one', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    expect(openCutOver('/account/delete?why=x').replaced).toBe('https://accounts.muon3d.com/account/privacy?why=x#delete')
    expect(openCutOver('/account/delete#confirm').replaced).toBe('https://accounts.muon3d.com/account/privacy#confirm')
  })

  it('keeps account redirects independent of the sign-in flag', () => {
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(false)
    expect(openCutOver('/account/privacy?export=t1').replaced).toBe('https://accounts.muon3d.com/account/privacy?export=t1')
    vi.spyOn(accountsMod, 'accountsSignInEnabled').mockReturnValue(true)
    const tokens = openCutOver('/account/tokens?x=1')
    expect(tokens.replaced).toBe('https://accounts.muon3d.com/account/tokens?x=1')
    expect(tokens.next).toHaveBeenCalledWith(false)
    expect(openCutOver('/account/appearance?x=1').replaced).toBeNull()
  })
})

describe('carriedQueryAndHash and withQueryAndHash', () => {
  const at = (pathname: string, search: string, hash: string) => ({ pathname, search, hash })

  it('uses the browser\'s own search and hash on a page load', () => {
    expect(carriedQueryAndHash({ path: '/account/privacy', fullPath: '/account/privacy?export=x' }, at('/account/privacy', '?export=a%2Bb', '#h')))
      .toBe('?export=a%2Bb#h')
  })

  it('falls back to the route\'s encoded fullPath for an in-app navigation', () => {
    expect(carriedQueryAndHash({ path: '/account/privacy', fullPath: '/account/privacy?export=x#h' }, at('/files', '?a=1', '')))
      .toBe('?export=x#h')
    expect(carriedQueryAndHash({ path: '/account', fullPath: '/account' }, at('/files', '', ''))).toBe('')
  })

  it('adds nothing for nothing, and merges with a target that has its own query', () => {
    expect(withQueryAndHash('https://a/account', '')).toBe('https://a/account')
    expect(withQueryAndHash('https://a/account', '?')).toBe('https://a/account')
    expect(withQueryAndHash('https://a/p?k=1', '?x=2')).toBe('https://a/p?k=1&x=2')
  })
})
