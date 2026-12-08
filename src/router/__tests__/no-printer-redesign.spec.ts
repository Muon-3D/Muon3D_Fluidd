import { describe, expect, it } from 'vitest'
import type { RouteConfig } from 'vue-router'
import router from '@/router'

/** Every route record, children included, with the path it is mounted at. */
function allRoutes (routes: RouteConfig[], prefix = ''): Array<{ path: string, route: RouteConfig }> {
  return routes.flatMap(route => [
    { path: `${prefix}/${route.path}`.replace(/\/+/g, '/'), route },
    ...allRoutes(route.children ?? [], `${prefix}/${route.path}`)
  ])
}

describe('the printer-served Control redesign (E05 SPEC 17.3, R-035, R-089)', () => {
  it('R-035 no printer-home redesign route exists', () => {
    const routes = allRoutes(router.options.routes ?? [])
    expect(routes.length).toBeGreaterThan(10)
    const named = routes.filter(({ route }) => /printerHome/i.test(`${route.name ?? ''} ${JSON.stringify(route.meta ?? {})}`))
    expect(named.map(r => r.path)).toEqual([])
  })
})
