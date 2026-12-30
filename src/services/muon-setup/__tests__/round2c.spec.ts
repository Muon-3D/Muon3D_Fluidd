import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSetupClient } from '../client'
import { resetSetupState, setLocal, setupState } from '../state'
import { isSetupPage } from '../stop-key'
import { noteFoundNew, setupPage } from '../waiting'
import newState from './fixtures/state.01-new.json'

const ONE = 'ab'.repeat(32)
const TWO = 'cd'.repeat(32)

const answer = (body: unknown) => new Response(JSON.stringify({ result: body }))

/** Started by a test: stopped after it, also where it failed. */
const started: Array<{ stop: () => void }> = []

/** A link that answers reads with a new printer's state and a claim with `token`. */
function link (printerId: string, token: string, compared = () => true) {
  const posts: Array<Record<string, unknown>> = []
  const client = createSetupClient({
    printerId,
    compared,
    overBluetooth: true,
    transport: {
      fetch: async (_path, init) => {
        if (init?.method !== 'POST') return answer(newState)
        posts.push(JSON.parse(String(init.body)))
        return answer({ ok: true, error: null, state: newState, driver_token: token })
      }
    }
  })
  return { client, posts }
}

beforeEach(() => {
  resetSetupState()
  setLocal({ tokens: {} })
})
afterEach(() => {
  started.splice(0).forEach(client => client.stop())
  vi.restoreAllMocks()
})

describe('the claim token', () => {
  it('is filed under the link\'s proven id, so another device with the same name never gets it', async () => {
    const real = link(ONE, 'real')
    await real.client.get()
    await real.client.claimDriver()
    const other = link(TWO, 'other')
    await other.client.get()
    await other.client.claimDriver()
    await other.client.claimDriver()
    expect(other.posts[0]).not.toHaveProperty('driver_token')
    expect(other.posts[1].driver_token).toBe('other')
    expect(setupState.local.tokens).toEqual({ [`link:${ONE}`]: 'real', [`link:${TWO}`]: 'other' })
  })

  it('does not go from storage over a link before the characters are compared, and is dropped where they differ', async () => {
    let same = false
    setLocal({ tokens: { [`link:${ONE}`]: 'earlier' } })
    const one = link(ONE, 'real', () => same)
    await one.client.get()
    await one.client.claimDriver()
    expect(one.posts[0]).not.toHaveProperty('driver_token')
    // What this connection was just given goes back at once, and is not filed yet.
    await one.client.claimDriver()
    expect(one.posts[1].driver_token).toBe('real')
    expect(setupState.local.tokens).toEqual({ [`link:${ONE}`]: 'earlier' })
    same = true
    one.client.keepToken()
    expect(setupState.local.tokens).toEqual({ [`link:${ONE}`]: 'real' })
    await one.client.claimDriver()
    expect(one.posts[2].driver_token).toBe('real')
    one.client.forgetToken()
    expect(setupState.local.tokens).toEqual({})
    same = false
    await one.client.claimDriver()
    expect(one.posts[3]).not.toHaveProperty('driver_token')
  })

  it('dies with its connection: neither a stopped one nor a new one sends it before a new comparison', async () => {
    const first = link(ONE, 'real', () => false)
    await first.client.get()
    await first.client.claimDriver()
    first.client.stop()
    first.client.keepToken()
    await first.client.claimDriver().catch(() => null)
    expect(first.posts.slice(1).filter(body => 'driver_token' in body)).toEqual([])
    const second = link(ONE, 'next', () => false)
    await second.client.get()
    await second.client.claimDriver()
    expect(second.posts[0]).not.toHaveProperty('driver_token')
    expect(setupState.local.tokens).toEqual({})
  })
})

describe('the rest', () => {
  it('takes the key for the set-up only on its own pages', () => {
    // By the route's name, however the address was typed.
    expect(['setup', 'new-printer'].every(isSetupPage)).toBe(true)
    expect(['home', 'setup-find', 'printer-page', undefined].some(isSetupPage)).toBe(false)
  })

  it('names a set-up page only for four hex characters', () => {
    noteFoundNew('http://192.168.1.20', '..')
    expect(setupPage()).toBeNull()
    noteFoundNew('http://192.168.1.20', '8a7f')
    expect(setupPage()).toBe('/printers/new/8a7f')
  })

  it('says that another printer answers at the address', async () => {
    const client = createSetupClient({ origin: 'http://192.168.1.20', fetchImpl: async () => answer({ suffix: '1111', endpoint_id: ONE }) })
    expect(await client.learnPrinter('2222')).toBe(true)
    expect(await client.learnPrinter('1111')).toBe(false)
  })

  it('keeps the claim while the page is only hidden', async () => {
    const doc = { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn() }
    const posted = vi.fn()
    const client = createSetupClient({ printerId: ONE, overBluetooth: true, doc: doc as never, transport: { fetch: async (path, init) => { if (init?.method === 'POST') posted(path); return answer(newState) } } })
    started.push(client)
    client.start()
    doc.visibilityState = 'hidden'
    for (const [, heard] of doc.addEventListener.mock.calls) heard()
    expect(posted).not.toHaveBeenCalled()
  })
})
