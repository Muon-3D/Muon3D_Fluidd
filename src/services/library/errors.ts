/**
 * A refusal or a failure, by the service's stable code (`consent_required`,
 * `quota_exceeded`, `not_found`, …), or one of Fluidd's own: `not-signed-in`
 * (no account, or the service refused the assertion twice), `offline` (no
 * answer at all), `console` (the console would not give an assertion).
 */
export class LibraryError extends Error {
  constructor (readonly code: string, message: string, readonly status = 0, /** The service's own reason code when it gave one (`insufficient_scope`). */ readonly reason?: string) {
    super(message)
    this.name = 'LibraryError'
  }
}

export const notSignedIn = () => new LibraryError('not-signed-in', 'Sign in to Muon3D to use your Library.', 401)

/** The service's answer to a request that failed, as a LibraryError. */
export function libraryErrorFrom (status: number, body: unknown): LibraryError {
  if (status === 401) return notSignedIn()
  const error = (body as { error?: { code?: unknown, message?: unknown } } | null)?.error
  const code = typeof error?.code === 'string' && error.code ? error.code : `http-${status}`
  const message = typeof error?.message === 'string' && error.message ? error.message : `The Library answered ${status}.`
  return new LibraryError(code, message, status)
}
