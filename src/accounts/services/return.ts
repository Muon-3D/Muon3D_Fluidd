interface SignInQuery {
  client?: unknown
  return?: unknown
}

function returnClient (target: string): string | null {
  const ids = new URLSearchParams(target.slice('/authorize?'.length)).getAll('client_id')
  return ids.length === 1 && ids[0] && ids[0].trim() === ids[0] ? ids[0] : null
}

/** Vue Router has already decoded the outer query. Keep the inner OAuth query intact. */
export function parseReturn (query: SignInQuery): string | null {
  const target = query.return
  if (typeof target !== 'string' || !target.startsWith('/authorize?') ||
      /[^!-~]|[\\#]/.test(target) || !returnClient(target)) return null
  return target
}

export function clientIdOf (query: SignInQuery): string | null {
  const target = parseReturn(query)
  if (target) return returnClient(target)
  return typeof query.client === 'string' && query.client ? query.client : null
}

export function safeReturn (target: string | null, registeredClient: string | null): string {
  return target && registeredClient && parseReturn({ return: target }) && returnClient(target) === registeredClient
    ? target
    : '/account'
}
