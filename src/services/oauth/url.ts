/**
 * The `/authorize` URL of an OAuth 2.1 authorization-code + PKCE (S256) request. Pure, so Control's central login
 * (client `fluidd`) and the accounts site (client `accounts`, KAN-9877) build it the same way. Control sends no `scope` (the console grants the
 * client's registered one); the accounts site names the three it needs.
 */
export interface AuthorizeParams {
  clientId: string
  redirectUri: string
  challenge: string
  state: string
  /** `prompt=none`: answer with a code or `login_required`, never a sign-in page. */
  silent: boolean
  scope?: string
}

export function buildAuthorizeUrl (base: string, params: AuthorizeParams): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    code_challenge: params.challenge,
    code_challenge_method: 'S256',
    state: params.state
  })
  if (params.scope) query.set('scope', params.scope)
  if (params.silent) query.set('prompt', 'none')
  return `${base}/authorize?${query.toString()}`
}
