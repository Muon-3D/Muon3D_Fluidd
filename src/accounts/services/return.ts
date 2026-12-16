interface SignInQuery {
  client?: unknown
  return?: unknown
}

function returnClient (target: string): string | null {
  const ids = new URLSearchParams(target.slice('/authorize?'.length)).getAll('client_id')
  return ids.length === 1 && ids[0] && ids[0].trim() === ids[0] ? ids[0] : null
}

/**
 * A same-origin account page to come back to (`/account`, `/account/security`,
 * …): no second origin (`//host`, a scheme), no backslash or whitespace/control
 * characters, and no dot segments a browser might fold into another path.
 */
function isAccountReturn (target: string): boolean {
  if (target !== '/account' && !target.startsWith('/account/') && !target.startsWith('/account?')) return false
  // eslint-disable-next-line no-control-regex
  if (/[^!-~]|\\/.test(target)) return false
  const path = target.split(/[?#]/, 1)[0]
  return path.split('/').every(segment => {
    let decoded = segment
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      return false
    }
    return decoded !== '.' && decoded !== '..'
  })
}

/**
 * Vue Router has already decoded the outer query. Keep the inner OAuth query intact.
 * A return is either the OAuth continuation (`/authorize?…` with one client_id)
 * or a same-origin `/account` page (where `redirectToSignIn` sends a person
 * who was signed out of an account page); anything else is rejected.
 */
export function parseReturn (query: SignInQuery): string | null {
  const target = query.return
  if (typeof target !== 'string') return null
  if (isAccountReturn(target)) return target
  if (!target.startsWith('/authorize?') ||
      /[^!-~]|[\\#]/.test(target) || !returnClient(target)) return null
  return target
}

export function isStepUp (query: SignInQuery & { flow?: unknown }): boolean {
  if (query.flow) return true
  const target = parseReturn(query)
  if (!target?.startsWith('/authorize?')) return false
  const params = new URLSearchParams(target.slice('/authorize?'.length))
  return params.has('max_age') || params.getAll('prompt').some(value => value.split(' ').includes('login'))
}

export function clientIdOf (query: SignInQuery): string | null {
  const target = parseReturn(query)
  if (target?.startsWith('/authorize?')) return returnClient(target)
  return typeof query.client === 'string' && query.client ? query.client : null
}

export function confirmReturn (query: SignInQuery): string | null {
  const target = parseReturn(query)
  return target?.startsWith('/authorize?') && returnClient(target) === query.client ? target : null
}

export function safeReturn (target: string | null, registeredClient: string | null): string {
  const parsed = target ? parseReturn({ return: target }) : null
  if (!parsed) return '/account'
  if (isAccountReturn(parsed)) return parsed
  return registeredClient && returnClient(parsed) === registeredClient ? parsed : '/account'
}
