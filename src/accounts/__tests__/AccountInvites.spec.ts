import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { defineComponent, h, provide, ref } from 'vue'
import AccountInvites from '../views/account/AccountInvites.vue'
import { accountsApi } from '../services/account-api'
import { startAccountView } from '../services/shown-account'
import { ACCOUNT_PAGE_KEY, type AccountPageState } from '../views/account/page-state'

let query: Record<string, string> = {}
vi.mock('vue-router/composables', () => ({ useRoute: () => ({ path: '/account/printers', query, hash: '' }) }))

const invite = { id: 'inv1', printer_id: 'p1', printer_name: 'Studio M1', invited_by: 'Olive', role: 'operator', ends_at: null }
let list: unknown[]
let answerStatus: number
let calls: string[]
const refreshPrinters = vi.fn(async () => {})
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)) }
/** Waits for what the page shows, not for a number of turns: a slow machine needs more of them (KAN-13318). */
const shown = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 10 })

function mountCard (verified = true) {
  const state = {
    me: ref({ account: { email: 'gil@example.test' }, email_verified: verified }),
    online: ref(true),
    writesDisabled: ref(false),
    reloadKey: ref(0),
    reportFirstLoadError: vi.fn(),
    refreshPrinters
  } as unknown as AccountPageState
  const Host = defineComponent({ setup () { provide(ACCOUNT_PAGE_KEY, state); return () => h(AccountInvites as ComponentOptions<Vue>) } })
  return mount(Host as unknown as ComponentOptions<Vue>)
}

let view: ReturnType<typeof startAccountView>
beforeEach(async () => {
  view = startAccountView()
  localStorage.setItem('muon.accounts.token', 'account-token')
  query = {}
  list = [invite]
  answerStatus = 200
  calls = []
  refreshPrinters.mockClear()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    if (url === '/v1/me') return Response.json({ account: { id: 'a' } })
    if (method === 'GET') return new Response(JSON.stringify({ invites: list }))
    return new Response(JSON.stringify({ ok: true }), { status: answerStatus })
  }))
  await accountsApi.me()
})

afterEach(() => {
  view.close()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('shows who shares which printer, and Accept takes it', async () => {
  const w = mountCard()
  await shown(() => expect(w.text()).toContain('Studio M1'))
  expect(w.text()).toContain('From Olive · you can print')
  await w.find('[aria-label="Accept Studio M1"]').trigger('click')
  await shown(() => expect(w.find('[data-tid="invites"]').exists()).toBe(false))
  expect(calls).toContain('POST /v1/me/invites/inv1/accept')
  await shown(() => expect(refreshPrinters).toHaveBeenCalled())
  w.destroy()
})

it('Decline takes the invite away and accepts nothing', async () => {
  const w = mountCard()
  await shown(() => expect(w.find('[aria-label="Decline Studio M1"]').exists()).toBe(true))
  await w.find('[aria-label="Decline Studio M1"]').trigger('click')
  await shown(() => expect(w.find('[data-tid="invites"]').exists()).toBe(false))
  await flush()
  expect(calls.filter(c => !c.startsWith('GET'))).toEqual(['DELETE /v1/printers/p1/invites/inv1'])
  w.destroy()
})

it('says why the invite from the mail is not here', async () => {
  query = { invite: 'other' }
  list = []
  let w = mountCard()
  await shown(() => expect(w.find('[data-tid="invite-not-here"]').exists()).toBe(true))
  expect(w.find('[data-tid="invite-not-here"]').text()).toContain('You are signed in as gil@example.test.')
  w.destroy()
  w = mountCard(false)
  await shown(() => expect(w.find('[data-tid="invite-not-here"]').exists()).toBe(true))
  expect(w.find('[data-tid="invite-not-here"]').text()).toContain('Confirm your email address first.')
  w.destroy()
})

it('shows nothing on an ordinary visit without invites', async () => {
  list = []
  const w = mountCard()
  await shown(() => expect(calls.includes('GET /v1/me/invites')).toBe(true))
  await flush()
  expect(w.find('[data-tid="invites"]').exists()).toBe(false)
  w.destroy()
})

it('keeps the invite when the answer could not be saved', async () => {
  answerStatus = 503
  const w = mountCard()
  await shown(() => expect(w.find('[aria-label="Accept Studio M1"]').exists()).toBe(true))
  await w.find('[aria-label="Accept Studio M1"]').trigger('click')
  await shown(() => expect(w.find('[role="alert"]').exists()).toBe(true))
  expect(w.find('[role="alert"]').text()).toContain('Try again')
  expect(w.find('[data-tid="invite-row"]').exists()).toBe(true)
  w.destroy()
})
