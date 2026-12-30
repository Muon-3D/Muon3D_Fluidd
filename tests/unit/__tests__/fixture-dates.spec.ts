import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { AccountsFake, accountsResponse } from '../../../e2e/fakes/accounts'
import { answerConsole, CONSOLE, consoleState } from '../../../e2e/fakes/console'

// KAN-14595. Move well past the old deadlines without starting a browser.
const day = 86400
const future = Math.floor(Date.now() / 1000) + 3650 * day
afterEach(() => { vi.useRealTimers() })

it('issues the default token and handoff relative to the request, even years later', () => {
  vi.useFakeTimers({ now: future * 1000 })
  const state = new AccountsFake()
  accountsResponse(state, 'POST', '/v1/tokens', { permissions: ['files:read'] })
  expect(state.tokens[0]).toMatchObject({ created_at: future, expires_at: future + 30 * day })
  const reply = accountsResponse(state, 'POST', '/v1/handoff')
  expect(JSON.parse('body' in reply ? reply.body : '{}').expires_at).toBe(future + 60)
})

it('starts an invite link’s lifetime when the link is made', async () => {
  vi.useFakeTimers({ now: future * 1000 })
  const state = consoleState()
  const request = { method: () => 'POST', url: () => CONSOLE + '/v1/printers/p/links', postDataJSON: () => ({ lifetime: '1h' }) }
  await answerConsole({ request: () => request, fulfill: vi.fn() } as never, state)
  expect(state.links.p[0]).toMatchObject({ created_at: future, expires_at: future + 3600 })
})

it('keeps help coverage and deadlines ahead of the fixture clock and verification behind it', async () => {
  vi.useFakeTimers({ now: future * 1000 })
  const { HelpState } = await import('../../../e2e/fakes/help')
  const state = new HelpState()
  expect(Date.parse(state.printers[0].covered_until)).toBeGreaterThan(Date.now())
  expect(Date.parse(state.adminClaim.sla.due_at)).toBeGreaterThan(Date.now())
  expect(Date.parse(state.articles[0].verified_on)).toBeLessThan(Date.now())
  expect(Date.parse(state.claim.created_at)).toBe(Date.now())
})

it('keeps the relative order of Library publications and items', async () => {
  vi.useFakeTimers({ now: future * 1000 })
  const { publication, ownItem } = await import('../../../e2e/fakes/models')
  expect(Date.parse(publication(1).created_at)).toBe(Date.now() - 3600000)
  expect(Date.parse(ownItem('a').updated_at)).toBe(Date.now() - 7200000)
})

// Also cover the fixtures embedded in Playwright specs, which Vitest cannot import.
// Consent version identifiers are protocol constants, not dates on the fixture clock.
it.each(['accounts', 'accounts-host', 'fakes'])('avoids fixed timestamps in e2e/%s', dir => {
  const root = 'e2e/' + dir
  const fixed = /\b(?:\w+_at|last_seen|online_since|NOW)\s*[:=]\s*\d[\d_]*\b|\b1_?\d{3}_?\d{3}_?\d{3}\b|Date.UTC\(\d{4}|\b20\d\d-\d\d-\d\d/
  const hits = readdirSync(root).filter(file => file.endsWith('.ts')).flatMap(file => {
    const source = readFileSync(root + '/' + file, 'utf8').replace(/\b(?:promise_version|version): '\d{4}-\d\d-\d\d'/g, '')
    return source.split('\n').flatMap((line, i) => fixed.test(line) ? [file + ':' + (i + 1)] : [])
  })
  expect(hits).toEqual([])
})
