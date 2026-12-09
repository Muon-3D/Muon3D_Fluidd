import { describe, expect, it, test } from 'vitest'
import router from '@/router'

describe('Muon3D account routes', () => {
  test.each([
    ['/', 'Printers'],
    ['/link', 'Link a printer']
  ])('%s resolves to %s and renders without a printer connection', (path, name) => {
    const route = router.resolve(path).route

    expect(route.name).toBe(name)
    expect(route.matched).toHaveLength(1)
    expect(route.matched[0].meta.printerIndependent).toBe(true)
  })

  test.each(['/setup', '/setup?step=network'])('%s resolves to the lazy setup page, which needs no printer connection', (path) => {
    const route = router.resolve(path).route

    expect(route.name).toBe('setup')
    expect(route.matched).toHaveLength(1)
    expect(route.matched[0].meta.printerIndependent).toBe(true)
    // A loader, not a component constructor (those carry a cid): the setup
    // chunk loads only on this route. /link is lazy too now (KAN-525), so the
    // check that it really is a chunk loader, not an odd component, is that
    // calling it answers a promise.
    const component = route.matched[0].components.default as { cid?: number } & (() => unknown)
    expect(typeof component).toBe('function')
    expect(component.cid).toBeUndefined()
    const loaded = component()
    expect(loaded).toBeDefined()
    expect(typeof (loaded as Promise<unknown>).then).toBe('function')
  })

  test.each([
    ['/printers/new/367a', undefined],
    ['/printers/new/367a?from=hotspot', 'hotspot']
  ])('%s resolves to the lazy new-printer start page with no printer connection (KAN-9303)', (path, from) => {
    const route = router.resolve(path).route

    expect(route.name).toBe('new-printer')
    expect(route.params.id).toBe('367a')
    expect(route.query.from).toBe(from)
    expect(route.matched[0].meta.printerIndependent).toBe(true)
    const component = route.matched[0].components.default as { cid?: number } & (() => unknown)
    expect(component.cid).toBeUndefined()
    expect(typeof (component() as Promise<unknown>).then).toBe('function')
  })

  it("keeps the literal path '/printers/new/:id', which MuonOS greps the build for (KAN-9476)", () => {
    const route = router.resolve('/printers/new/367a').route
    expect(route.matched[0].path.startsWith('/printers/new/:id')).toBe(true)
  })

  test.each(['/printers/new/zz', '/printers/new/hello-world', '/printers/new/12345', '/printers/new/367a/extra'])('%s is the not-found page, not set-up (KAN-9303)', (path) => {
    expect(router.resolve(path).route.name).not.toBe('new-printer')
    expect(router.resolve(path).route.name).toBe('404')
  })

  it('sends the old fleet address to Printers, which holds the fleet now', () => {
    expect(router.resolve('/fleet').route.name).toBe('Printers')
  })

  test.each(['/managed/sign-in', '/onboarding', '/link-printer'])('the retired placeholder %s is gone', (path) => {
    expect(router.resolve(path).route.name).not.toBe('Managed sign in')
    // They fall to the plain 404 page (KAN-9335), which is not a printer's page.
    expect(router.resolve(path).route.name).toBe('404')
  })
})
