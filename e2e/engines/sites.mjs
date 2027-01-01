// Two sites of one name and a separate printer origin on this machine, for sign-in-beside.spec.ts (KAN-13770): the built Control as
// https://control.muon3d.com and a stand-in for accounts as https://accounts.muon3d.com. Their real names, because what is
// being tried is what a browser does between two addresses of one site. Browsers get here through the proxy below, which
// takes every address to this process: nothing leaves the machine.
//
//   node e2e/engines/sites.mjs <port of the proxy> [dist]
//
// Everything a test chooses is a cookie of its own browser, so tests can run side by side:
//   https://accounts.muon3d.com/stand-in?session=1  signed in at accounts
//   https://accounts.muon3d.com/stand-in?silent=1   accounts does not answer the first /authorize
//   https://control.muon3d.com/stand-in?bff=1       the console keeps the session in a cookie
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

const port = Number(process.argv[2] || 8098)
const dist = path.resolve(process.argv[3] || 'dist')
if (!existsSync(path.join(dist, 'index.html'))) throw new Error(`No built Control in ${dist}: run npm run build first`)

const CONTROL = 'https://control.muon3d.com'
const ACCOUNTS = 'https://accounts.muon3d.com'
const ACCOUNT = { id: 'acct-e2e', email: 'jack@example.test', name: 'Jack' }
const TYPES = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', wasm: 'application/wasm', webmanifest: 'application/manifest+json' }

/** As the real accounts sends them with every answer, its redirects included. */
const ACCOUNTS_HEADERS = {
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'cross-origin-resource-policy': 'same-site',
  'cache-control': 'no-store'
}

/** code -> its PKCE challenge; each is good once. */
const codes = new Map()
const redeem = (code, verifier) => {
  const challenge = codes.get(code)
  codes.delete(code)
  return !!challenge && createHash('sha256').update(verifier ?? '').digest('base64url') === challenge
}

const cookie = (request, name) => new RegExp(`(?:^|; )${name}=([^;]*)`).exec(request.headers.cookie ?? '')?.[1]
const setCookie = (name, value, seconds = 3600) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`
const body = async request => {
  let text = ''
  for await (const part of request) text += part
  return text
}
const json = (response, status, value, headers = {}) => {
  response.writeHead(status, { 'content-type': 'application/json', ...headers })
  response.end(JSON.stringify(value))
}

async function accounts (request, response, url) {
  if (url.pathname === '/stand-in') {
    const set = []
    if (url.searchParams.has('session')) set.push(setCookie('__Host-muon3d_session', 'x'))
    if (url.searchParams.has('silent')) set.push(setCookie('silent', '1'))
    response.writeHead(200, { 'content-type': 'text/html', 'set-cookie': set, ...ACCOUNTS_HEADERS })
    return response.end('accounts')
  }
  if (url.pathname === '/authorize') {
    // The first question stays open; the next one is answered.
    if (cookie(request, 'silent')) {
      response.writeHead(200, { 'set-cookie': setCookie('silent', '', 0), 'content-type': 'text/html', ...ACCOUNTS_HEADERS })
      return response.write(' ')
    }
    const q = url.searchParams
    const back = new URLSearchParams({ state: q.get('state'), iss: ACCOUNTS })
    if (cookie(request, '__Host-muon3d_session')) {
      const code = randomUUID()
      codes.set(code, q.get('code_challenge'))
      back.set('code', code)
    } else back.set('error', 'login_required')
    response.writeHead(303, { location: `${q.get('redirect_uri')}?${back}`, ...ACCOUNTS_HEADERS })
    return response.end()
  }
  if (url.pathname === '/token') {
    const cors = { 'access-control-allow-origin': CONTROL, 'access-control-allow-headers': '*' }
    if (request.method === 'OPTIONS') return response.writeHead(204, cors).end()
    const form = new URLSearchParams(await body(request))
    if (!redeem(form.get('code'), form.get('code_verifier'))) return json(response, 400, { error: 'invalid_grant' }, cors)
    return json(response, 200, { access_token: 'issued-access', refresh_token: 'issued-refresh', token_type: 'Bearer', expires_in: 900 }, cors)
  }
  response.writeHead(404, ACCOUNTS_HEADERS).end()
}

async function control (request, response, url) {
  if (url.pathname === '/stand-in') {
    response.writeHead(200, { 'content-type': 'text/html', 'set-cookie': setCookie('bff', '1') })
    return response.end('control')
  }
  if (url.pathname === '/bff/capabilities') return cookie(request, 'bff') ? json(response, 200, { cookie_session: true, version: 1 }) : json(response, 404, {})
  if (url.pathname === '/bff/session') {
    const asked = JSON.parse(await body(request))
    if (!redeem(asked.code, asked.code_verifier)) return json(response, 400, { error: 'invalid_grant' })
    return json(response, 200, { account: ACCOUNT, expires_at: 2_000_000_000, idle_expires_at: 1_900_000_000 }, { 'set-cookie': setCookie('__Host-control', 'x') })
  }
  if (url.pathname === '/v1/me') {
    const known = request.headers.authorization === 'Bearer issued-access' || cookie(request, '__Host-control')
    return known ? json(response, 200, { account: ACCOUNT, orgs: [], staff_roles: [] }) : json(response, 401, { error: 'sign in' })
  }
  if (url.pathname === '/v1/printers') return json(response, 200, { printers: [] })
  if (url.pathname.startsWith('/v1/')) return json(response, 404, {})
  let file = path.join(dist, url.pathname)
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
    if (url.pathname.startsWith('/assets/')) return response.writeHead(404).end()
    file = path.join(dist, 'index.html')
  }
  response.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] ?? 'application/octet-stream' })
  createReadStream(file).pipe(response)
}

const keys = mkdtempSync(path.join(tmpdir(), 'control-engines-'))
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=control.muon3d.com',
  '-addext', 'subjectAltName=DNS:*.muon3d.com', '-keyout', path.join(keys, 'key.pem'), '-out', path.join(keys, 'cert.pem')], { stdio: 'ignore' })
const sites = https.createServer({ key: readFileSync(path.join(keys, 'key.pem')), cert: readFileSync(path.join(keys, 'cert.pem')) }, (request, response) => {
  const url = new URL(request.url, `https://${request.headers.host}`)
  const site = { [CONTROL]: control, [ACCOUNTS]: accounts, 'https://printer.test': control }[url.origin]
  if (!site) return response.writeHead(404, { 'access-control-allow-origin': '*' }).end()
  site(request, response, url).catch(error => { response.destroy(error) })
})
rmSync(keys, { recursive: true })

sites.listen(0, '127.0.0.1', () => {
  // GET / is Playwright asking whether this is up.
  const proxy = http.createServer((_request, response) => response.end('up'))
  proxy.on('connect', (_request, browser, head) => {
    const site = net.connect(sites.address().port, '127.0.0.1', () => {
      browser.write('HTTP/1.1 200 OK\r\n\r\n')
      site.write(head)
      browser.pipe(site)
      site.pipe(browser)
    })
    site.on('error', () => browser.destroy())
    browser.on('error', () => site.destroy())
  })
  proxy.listen(port, '127.0.0.1')
})
