/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-13770: whether the person is signed in at accounts is asked in a hidden frame beside the page, never with a trip
 * of the page itself. jsdom loads no frames, so each test plays the browser: it says where the frame has come to.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { challengeFor } from '@/services/oauth/pkce'
import { askAgainWhenSeen } from '@/services/startup/session-start'
import { accountsUnanswered, checkCentralSession, holdSilentSignIn, RESIGNIN_GAP_MS, sessionUnknown, startCentralSignIn } from '../centralLogin'
import { storedRefreshToken, storedToken, storeRefreshToken, storeToken } from '../api'

const CONTROL = 'https://control.muon3d.com'
const ACCOUNTS = 'https://accounts.muon3d.com'
const ADDRESS = '/library?view=grid#card'

/** The frame sits in a closed shadow root, which only whoever made it can open: here, by watching it being made. */
const roots: ShadowRoot[] = []
const attachShadow = Element.prototype.attachShadow
const frames = () => roots.filter(root => root.host.isConnected).flatMap(root => [...root.querySelectorAll('iframe')])

/** The frame this check made, once it is there. */
async function asked (): Promise<{ frame: HTMLIFrameElement, ask: URL }> {
  await vi.waitFor(() => expect(frames()).toHaveLength(1))
  const frame = frames()[0]
  return { frame, ask: new URL(frame.src) }
}

/** The frame has come to `address`; null: to a page of another origin, which may not be read. */
function arrive (frame: HTMLIFrameElement, address: string | null) {
  Object.defineProperty(frame, 'contentWindow', {
    configurable: true,
    get: () => ({ get location () { if (address === null) throw new DOMException('Blocked', 'SecurityError'); return { href: address } } })
  })
  frame.dispatchEvent(new Event('load'))
}

const back = (ask: URL, query: Record<string, string>, more = '') =>
  `${CONTROL}/?${new URLSearchParams({ state: ask.searchParams.get('state')!, iss: ACCOUNTS, ...query })}${more}`

const tokenAnswer = () => new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', token_type: 'Bearer', expires_in: 900 }), { status: 200, headers: { 'content-type': 'application/json' } })

let fetches: Array<{ url: string, body: URLSearchParams }>

beforeEach(() => {
  roots.length = 0
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    const root = attachShadow.call(this, init)
    roots.push(root)
    return root
  })
  localStorage.clear()
  sessionStorage.clear()
  vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', 'true')
  window.history.replaceState(null, '', ADDRESS)
  fetches = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    fetches.push({ url, body: new URLSearchParams(String(init?.body)) })
    return tokenAnswer()
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  roots.forEach(root => root.host.remove())
  window.history.replaceState(null, '', '/')
  localStorage.clear()
  sessionStorage.clear()
})

describe('asking accounts beside the page', () => {
  it('asks /authorize with prompt=none in a hidden frame that may run no script, and the page keeps its address', async () => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    expect(`${ask.origin}${ask.pathname}`).toBe(`${ACCOUNTS}/authorize`)
    expect(Object.fromEntries(ask.searchParams)).toMatchObject({ prompt: 'none', client_id: 'fluidd', code_challenge_method: 'S256', redirect_uri: `${CONTROL}/` })
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin')
    expect(frame.referrerPolicy).toBe('no-referrer')
    // Not shown, and not to be found by going through the page.
    expect((roots[0].host as HTMLElement).style.display).toBe('none')
    expect(roots[0].mode).toBe('closed')
    expect((roots[0].host as HTMLElement).shadowRoot).toBeNull()
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
    // Nothing of the question is kept where another page or a later load could find it.
    expect(sessionStorage.getItem('muon.cloud.authorize')).toBeNull()
    expect(JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage })).not.toContain(ask.searchParams.get('state'))

    arrive(frame, back(ask, { error: 'login_required' }))
    await check
    expect(frames()).toHaveLength(0)
    expect(fetches).toHaveLength(0)
    expect(storedToken()).toBeNull()
    expect(`${location.pathname}${location.search}${location.hash}`).toBe(ADDRESS)
  })

  it('signs in with the code that comes back, redeemed with the verifier of that very question', async () => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    arrive(frame, back(ask, { code: 'code-1' }))
    await check
    expect(fetches.map(f => f.url)).toEqual([`${ACCOUNTS}/token`])
    expect(fetches[0].body.get('code')).toBe('code-1')
    expect(await challengeFor(fetches[0].body.get('code_verifier')!)).toBe(ask.searchParams.get('code_challenge'))
    expect([storedToken(), storedRefreshToken()]).toEqual(['a', 'r'])
    // Once that session has ended the tab may ask again, but not at once: that could go round and round.
    expect(sessionStorage.getItem('muon.cloud.silent')).toBeNull()
    storeToken(null)
    storeRefreshToken(null)
    await checkCentralSession()
    expect(frames()).toHaveLength(0)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + RESIGNIN_GAP_MS)
    const again = checkCentralSession()
    const second = await asked()
    arrive(second.frame, back(second.ask, { error: 'login_required' }))
    await again
    expect(`${location.pathname}${location.search}${location.hash}`).toBe(ADDRESS)
  })

  it('takes the address as soon as it is there, without waiting for the page behind it', async () => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    Object.defineProperty(frame, 'contentWindow', { configurable: true, get: () => ({ location: { href: back(ask, { code: 'code-1' }) } }) })
    await check
    expect(storedToken()).toBe('a')
    expect(frames()).toHaveLength(0)
  })

  it('asks once per tab, and not with a session, after signing out here, or from the pages that sign in themselves', async () => {
    sessionStorage.setItem('muon.cloud.silent', '1')
    await checkCentralSession()
    sessionStorage.clear()
    storeToken('t')
    await checkCentralSession()
    storeToken(null)
    holdSilentSignIn()
    await checkCentralSession()
    sessionStorage.clear()
    window.history.replaceState(null, '', '/signed-out')
    await checkCentralSession()
    expect(frames()).toHaveLength(0)

    window.history.replaceState(null, '', '/')
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    arrive(frame, back(ask, { error: 'login_required' }))
    await check
    await checkCentralSession()
    expect(frames()).toHaveLength(0)
  })
})

describe('answers that are no answer', () => {
  const cases: Array<[string, (ask: URL) => string | null]> = [
    ['another state', ask => back(ask, { code: 'c', state: 'not-ours' })],
    ['the state twice', ask => back(ask, { code: 'c' }, `&state=${ask.searchParams.get('state')}`)],
    ['no issuer', ask => `${CONTROL}/?code=c&state=${ask.searchParams.get('state')}`],
    ['another issuer', ask => back(ask, { code: 'c', iss: 'https://elsewhere.example' })],
    ['two codes', ask => back(ask, { code: 'c' }, '&code=d')],
    ['a code with an error', ask => back(ask, { code: 'c', error: 'server_error' })],
    ['another page of ours', ask => back(ask, { code: 'c' }).replace(`${CONTROL}/?`, `${CONTROL}/other?`)],
    ['another origin', ask => back(ask, { code: 'c' }).replace(CONTROL, 'https://elsewhere.example')],
    ['a fragment', ask => back(ask, { code: 'c' }, '#x')],
    ['a page that may not be read', () => null]
  ]
  it.each(cases)('%s redeems nothing and leaves the tab signed out', async (_name, address) => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    arrive(frame, address(ask))
    await check
    expect(fetches).toHaveLength(0)
    expect(storedToken()).toBeNull()
    expect(frames()).toHaveLength(0)
    expect(`${location.pathname}${location.search}${location.hash}`).toBe(ADDRESS)
  })

  /** A check that nobody answers, to its end. */
  async function unansweredCheck () {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const check = checkCentralSession()
    await vi.waitFor(() => expect(frames()).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(5000)
    await check
    vi.useRealTimers()
  }

  it('gives up after five seconds, takes the frame away and stays signed out', async () => {
    await unansweredCheck()
    expect(frames()).toHaveLength(0)
    expect(storedToken()).toBeNull()
  })

  it('without an answer the next load asks again; with one it is settled for this tab', async () => {
    await unansweredCheck()
    expect(accountsUnanswered()).toBe(true)
    // Not found out is not signed out (KAN-13799).
    expect(sessionUnknown()).toBe(true)
    const check = checkCentralSession()
    expect(sessionUnknown()).toBe(true)
    const { frame, ask } = await asked()
    arrive(frame, back(ask, { error: 'login_required' }))
    await check
    expect(accountsUnanswered()).toBe(false)
    expect(sessionUnknown()).toBe(false)
    await checkCentralSession()
    expect(frames()).toHaveLength(0)
  })

  it.each(['temporarily_unavailable', 'server_error', 'interaction_required'])('%s says nothing about the person: not settled', async error => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    arrive(frame, back(ask, { error }))
    await check
    expect(sessionUnknown()).toBe(true)
    expect(sessionStorage.getItem('muon.cloud.silent')).toBeNull()
  })

  it('a session found settles it at once', async () => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    expect(sessionUnknown()).toBe(true)
    arrive(frame, back(ask, { code: 'code-1' }))
    await check
    expect(sessionUnknown()).toBe(false)
    storeToken(null)
    storeRefreshToken(null)
    expect(sessionUnknown()).toBe(false)
  })

  it('a code that could not be exchanged is no answer either', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    arrive(frame, back(ask, { code: 'c' }))
    await check
    expect(accountsUnanswered()).toBe(true)
    expect(sessionStorage.getItem('muon.cloud.silent')).toBeNull()
  })

  it('leaves the mark of a sign-out alone, however late its own end comes', async () => {
    const check = checkCentralSession()
    const { frame } = await asked()
    holdSilentSignIn()
    arrive(frame, null)
    await check
    expect(sessionStorage.getItem('muon.cloud.silent')).toBe('1')
    expect(accountsUnanswered()).toBe(false)
  })

  it('asks once more by itself when the page is seen again, and hands on the session it finds', async () => {
    await unansweredCheck()
    const adopt = vi.fn(async () => {})
    askAgainWhenSeen(adopt)
    expect(frames()).toHaveLength(0)
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    const { frame, ask } = await asked()
    expect(adopt).not.toHaveBeenCalled()
    arrive(frame, back(ask, { code: 'code-2' }))
    await vi.waitFor(() => expect(adopt).toHaveBeenCalledOnce())
    expect(storedToken()).toBe('a')
    window.dispatchEvent(new Event('focus'))
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(frames()).toHaveLength(0)
  })

  it('does not ask again after an answer, and hands on nothing when there is still none', async () => {
    const adopt = vi.fn(async () => {})
    const check = checkCentralSession()
    const first = await asked()
    arrive(first.frame, back(first.ask, { error: 'login_required' }))
    await check
    askAgainWhenSeen(adopt)
    window.dispatchEvent(new Event('focus'))
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(frames()).toHaveLength(0)

    sessionStorage.clear()
    await unansweredCheck()
    askAgainWhenSeen(adopt)
    window.dispatchEvent(new Event('focus'))
    const second = await asked()
    arrive(second.frame, null)
    await vi.waitFor(() => expect(frames()).toHaveLength(0))
    window.dispatchEvent(new Event('focus'))
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(frames()).toHaveLength(0)
    expect(adopt).not.toHaveBeenCalled()
  })
})

describe('what happens meanwhile stands', () => {
  it('drops the answer when the person presses Sign in, whose own trip keeps its state', async () => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    await startCentralSignIn({ silent: false }, vi.fn())
    const pending = sessionStorage.getItem('muon.cloud.authorize')
    arrive(frame, back(ask, { code: 'c' }))
    await check
    expect(fetches).toHaveLength(0)
    expect(pending).not.toBeNull()
    expect(sessionStorage.getItem('muon.cloud.authorize')).toBe(pending)
  })

  it('drops the answer when another tab has signed in', async () => {
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    storeToken('other-tab')
    arrive(frame, back(ask, { code: 'c' }))
    await check
    expect(fetches).toHaveLength(0)
    expect(storedToken()).toBe('other-tab')
  })

  it('drops the tokens when the person signs out during the exchange', async () => {
    let answer!: (r: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { answer = resolve })))
    const check = checkCentralSession()
    const { frame, ask } = await asked()
    arrive(frame, back(ask, { code: 'c' }))
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    holdSilentSignIn()
    answer(tokenAnswer())
    await check
    expect(storedToken()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
  })
})
