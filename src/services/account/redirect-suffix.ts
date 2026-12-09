/**
 * The query and hash to carry across a cross-host account redirect (KAN-9488): the data-export email link
 * `/account/privacy?export=<token>` and `/account?return=...` must land with them intact.
 *
 * On a full page load the browser's own `search` and `hash` are used as typed, so nothing is decoded and
 * re-encoded. For an in-app navigation (where `window.location` still shows the previous page) the route's
 * `fullPath` is used, which vue-router has encoded once.
 */
interface RouteLike { path: string, fullPath: string }

export function carriedQueryAndHash (
  to: RouteLike,
  location: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location
): string {
  if (location.pathname === to.path) return `${location.search}${location.hash}`
  const at = to.fullPath.search(/[?#]/)
  return at === -1 ? '' : to.fullPath.slice(at)
}

/**
 * `target` with the carried query and hash added. A hash already on the target (`/privacy#delete`) is kept
 * unless the link brought its own; a query on the target is merged ahead of the carried one.
 */
export function withQueryAndHash (target: string, carried: string): string {
  if (!carried) return target
  const hashAt = carried.indexOf('#')
  const query = hashAt === -1 ? carried : carried.slice(0, hashAt)
  const hash = hashAt === -1 ? '' : carried.slice(hashAt)
  const [base, ownHash = ''] = splitHash(target)
  const joined = query === '' || query === '?' ? base : `${base}${base.includes('?') ? '&' : '?'}${query.slice(1)}`
  return `${joined}${hash || ownHash}`
}

function splitHash (url: string): [string, string] {
  const at = url.indexOf('#')
  return at === -1 ? [url, ''] : [url.slice(0, at), url.slice(at)]
}
