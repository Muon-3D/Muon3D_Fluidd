import { afterEach, describe, expect, it, test, vi } from 'vitest'
import router from '@/router'
import { setActiveSlugSource, setForeignSlugSource } from '../printerSlugSource'
import { isPrinterPagePath, pageOfRoute, scopedPath } from '../printerPagePaths'
import { foreignRegistry, foreignSlug } from '@/services/foreign-printers/registry'
import type { NavigationGuard } from 'vue-router'

afterEach(() => {
  setActiveSlugSource(() => null)
  setForeignSlugSource(() => false)
})

describe("a printer's pages", () => {
  it('redirects unsupported foreign pages to that printer overview', () => {
    const record = { id: 'route-foreign', kind: 'octoprint' as const, name: 'Octo', host: '192.168.1.9', via: 'direct' as const, formFactor: 'bed-slinger' as const, credentialsRef: null, addedAt: 0 }
    foreignRegistry.records.push(record)
    setForeignSlugSource(slug => slug === foreignSlug(record))
    try {
      const slug = foreignSlug(record)
      for (const page of ['control', 'maintenance', 'settings', 'console']) {
        const route = router.resolve(`/${slug}/${page}`).route
        const next = vi.fn()
        const guard = route.matched[0].beforeEnter as unknown as NavigationGuard
        guard(route, router.resolve('/').route, next)
        expect(next).toHaveBeenCalledWith(`/${slug}`)
      }
    } finally { foreignRegistry.records.splice(0) }
  })

  test.each([
    ['/boxwood-367a', 'Overview'],
    ['/boxwood-367a/jobs', 'Jobs'],
    ['/boxwood-367a/console', 'Console'],
    ['/boxwood-367a/settings', 'Settings'],
    ['/boxwood-367a/camera/front', 'Camera'],
    ['/boxwood-367a/camera', 'Camera'],
    ['/workshop-one-367a/history', 'History'],
    ['/p-printer-a1b2/system', 'System'],
    ['/boxwood-367a/connection', 'Connection']
  ])('%s is %s, for that printer', (path, name) => {
    const route = router.resolve(path).route
    expect(route.name).toBe(name)
    expect(route.params.printer).toBe(path.split('/')[1])
  })

  test.each(['/link', '/join', '/sign-in', '/setup', '/fleet', '/login'])('%s is not a printer', (path) => {
    expect(router.resolve(path).route.params.printer).toBeUndefined()
  })

  it('does not open the old icons gallery', () => {
    const route = router.resolve('/icons').route
    expect(route.name).toBe('404')
    expect(route.matched[0].path).toBe('*')
    expect(route.params.printer).toBeUndefined()
  })

  it('opens Printers at the root', () => {
    expect(router.resolve('/').route.name).toBe('Printers')
    expect(router.resolve('/').route.meta?.printerIndependent).toBe(true)
    expect(router.resolve('/welcome').route.name).toBe('Printers')
  })
})

describe('an old address without a printer', () => {
  test.each([
    ['/jobs', '/walnut-8987/jobs'],
    ['/settings#auth', '/walnut-8987/settings#auth'],
    ['/camera/front', '/walnut-8987/camera/front'],
    ['/camera', '/walnut-8987/camera'],
    ['/configure?root=config', '/walnut-8987/configure?root=config']
  ])('%s goes to the same page of the printer Fluidd is on: %s', (path, to) => {
    setActiveSlugSource(() => 'walnut-8987')
    expect(router.resolve(path).route.fullPath).toBe(to)
  })

  it('keeps the bookmarked printer and query when opening the Macros panel', () => {
    setActiveSlugSource(() => 'walnut-8987')
    const route = router.resolve('/boxwood-367a/settings/macros/abc?from=old').route
    expect(route.fullPath).toBe('/boxwood-367a/settings?from=old#macros')
  })

  it('redirects an old macro category bookmark to the Macros settings panel', () => {
    setActiveSlugSource(() => 'walnut-8987')
    const route = router.resolve('/settings/macros/abc').route
    expect(route.name).toBe('Settings')
    expect(route.fullPath).toBe('/walnut-8987/settings#macros')
  })

  it('goes to Printers when Fluidd is on no printer', () => {
    expect(router.resolve('/jobs').route.fullPath).toBe('/')
  })

  it('is a page with no printer for the slicer, which works without one', () => {
    expect(router.resolve('/slice').route.name).toBe('Slice (no printer)')
  })
})

describe('links written without the printer', () => {
  it('are for the printer Fluidd is on', () => {
    expect(scopedPath('/', 'walnut-8987')).toBe('/walnut-8987')
    expect(scopedPath('/jobs', 'walnut-8987')).toBe('/walnut-8987/jobs')
    expect(scopedPath('/settings#theme', 'walnut-8987')).toBe('/walnut-8987/settings#theme')
    expect(scopedPath('/fleet', 'walnut-8987')).toBe('/fleet')
    expect(scopedPath('/jobs', null)).toBe('/jobs')
  })

  it('know which pages belong to a printer', () => {
    expect(isPrinterPagePath('/jobs')).toBe(true)
    expect(isPrinterPagePath('/jobsite')).toBe(false)
    expect(isPrinterPagePath('/link')).toBe(false)
  })
})

describe('the page a route is, without its printer', () => {
  test.each([
    ['/boxwood-367a', '/'],
    ['/boxwood-367a/console', '/console'],
    ['/p-printer-a1b2/diagnostics', '/diagnostics'],
    ['/link', '/link'],
    ['/', '/']
  ])('%s is %s', (path, page) => {
    expect(pageOfRoute(router.resolve(path).route)).toBe(page)
  })
})

it('keeps Design in the printer frame without a printer upload target', () => {
  vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
  try {
    const route = router.resolve('/boxwood-367a/design').route
    expect(route.name).toBe('Design')
    expect(route.meta).toMatchObject({ frame: 'printer', printerIndependent: true, fullPage: true, noMode: true, keepOnPrinterSwitch: true })
    expect(route.meta?.fileDropRoot).toBeUndefined()
    expect(scopedPath('/design', 'local')).toBe('/local/design')
  } finally { vi.unstubAllEnvs() }
})

it('does not load a bookmarked Design page in a disabled build', () => {
  const route = router.resolve('/boxwood-367a/design').route
  const next = vi.fn()
  const guard = route.matched[0].beforeEnter as unknown as NavigationGuard
  guard(route, router.resolve('/').route, next)
  expect(next).toHaveBeenCalledWith('/boxwood-367a')
})
