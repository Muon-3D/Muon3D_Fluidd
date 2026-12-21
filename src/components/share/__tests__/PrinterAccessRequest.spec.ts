import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { announceAccount, identityOf, SIGNED_OUT } from '@/services/muon-cloud/account-events'
import PrinterAccessRequest from '../PrinterAccessRequest.vue'

const api = vi.hoisted(() => ({
  requestAccess: vi.fn(),
  approval: vi.fn(),
  refreshPrinters: vi.fn(),
  cloudState: { account: { id: 'me' } as { id: string } | null }
}))
vi.mock('@/services/account/api', () => ({ accountApi: api }))
vi.mock('@/services/muon-cloud/state', () => api)

const render = (printerId: string | null = 'newt') => mount(PrinterAccessRequest, { propsData: { printerId } })
beforeEach(() => {
  api.cloudState.account = { id: 'me' }
  announceAccount(identityOf(api.cloudState.account))
  api.requestAccess.mockResolvedValue({ status: 'pending', id: 'approval-1', expires_at: 123 })
})
afterEach(() => {
  announceAccount(SIGNED_OUT)
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('never requests access by a display name or network address', () => {
  const w = render(null)
  expect(w.text()).toContain('Ask the owner to share it')
  expect(w.find('button').exists()).toBe(false)
})

it.each([
  ['http:', 'newt.local'],
  ['https:', 'abcdefghijklmnopqrst.muonlan.net']
])('continues from %s//%s without making an account call there', (protocol, hostname) => {
  vi.stubGlobal('location', { protocol, hostname })
  const id = 'ab12'.repeat(16)
  const w = render(id)
  const link = new URL((w.get('a').element as HTMLAnchorElement).href)
  expect(link.protocol).toBe('https:')
  expect(link.hash).toBe(`#/?requestAccess=${id}`)
  expect(w.find('button').exists()).toBe(false)
  expect(api.requestAccess).not.toHaveBeenCalled()
})

it('prompts a signed-out visitor to sign in before sending', async () => {
  api.cloudState.account = null
  const w = render()
  await w.find('button').trigger('click')
  expect(w.text()).toContain('Sign in')
  expect(w.emitted('sign-in')).toHaveLength(1)
  expect(api.requestAccess).not.toHaveBeenCalled()
})

it.each([
  [401, 'Sign in'],
  [403, 'Could not send'],
  [429, 'daily request limit'],
  [500, 'Could not send']
] as const)('explains a %i and allows retry', async (status, reason) => {
  api.requestAccess.mockRejectedValueOnce({ status })
  const w = render()
  await w.vm.submit()
  expect(w.text()).toContain(reason)
  await w.vm.submit()
  expect(w.text()).toContain("We've asked the owner")
})

// The console's 403s: the sentences it answers with today, and the code it would carry (never guessed from a bare 403).
it.each([
  ['the unverified address sentence', { status: 403, message: "Confirm this account's address first", body: { error: "confirm this account's address first" } }, 'Verify your email address'],
  ['a console code', { status: 403, message: 'Forbidden', body: { code: 'console.auth.email_unverified' } }, 'Verify your email address'],
  ['the wrong client sentence', { status: 403, message: 'Ask for access from the app or the browser where you are signed in', body: { error: 'ask for access from the app or the browser where you are signed in' } }, 'Sign in to Muon3D Control in a browser'],
  ['an unknown 403 (never blamed on the email)', { status: 403, message: 'Forbidden', body: { error: 'forbidden' } }, 'Could not send']
])('maps %s to the right line', async (_name, failure, reason) => {
  api.requestAccess.mockRejectedValueOnce(failure)
  const w = render()
  await w.vm.submit()
  expect(w.text()).toContain(reason)
  if (reason === 'Could not send') expect(w.text()).not.toContain('Verify your email')
})

it.each([
  ['pending', "We've asked the owner"],
  ['allowed', 'viewer access'],
  ['refused', 'declined'],
  ['expired', 'expired']
])('checks the returned approval without a second POST and shows %s', async (state, message) => {
  const w = render()
  expect(w.text()).toContain("You don't have access to this printer")
  expect(w.find('button').text()).toBe('Request access')
  await Promise.all([w.vm.submit(), w.vm.submit()])
  expect(api.requestAccess).toHaveBeenCalledWith('newt')
  expect(w.text()).toContain("We've asked the owner")
  expect(w.find('button').text()).toBe('Check now')
  api.approval.mockResolvedValue({ approval: { state, printer_id: null, printer_name: null } })
  await w.vm.submit()
  expect(api.approval).toHaveBeenCalledWith('approval-1')
  expect(api.requestAccess).toHaveBeenCalledTimes(1)
  expect(w.text()).toContain(message)
  expect(api.refreshPrinters).toHaveBeenCalledTimes(state === 'allowed' ? 1 : 0)
  expect(w.find('button').exists()).toBe(['expired', 'pending'].includes(state))
  if (state === 'expired') {
    await w.vm.submit()
    expect(api.requestAccess).toHaveBeenCalledTimes(2)
  }
})

it('keeps the pending id after a failed check and across views, only for this account and printer', async () => {
  const w = render()
  await w.vm.submit()
  api.approval.mockRejectedValueOnce(new Error())
  await w.vm.submit()
  expect(w.text()).toContain('Could not check')
  expect(render().text()).toContain('Check now')
  expect(render('sloe').text()).toContain('Request access')
  announceAccount(SIGNED_OUT)
  await w.vm.$nextTick()
  expect(w.text()).toContain('Request access')
})
