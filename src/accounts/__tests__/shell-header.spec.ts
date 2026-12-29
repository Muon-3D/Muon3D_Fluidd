import { mount } from '@vue/test-utils'
import Vue from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AccountShell from '../views/account/AccountShell.vue'
import { accountsApi } from '../services/account-api'
import { signOut } from '../services/session'

vi.mock('vue-router/composables', () => ({ useRoute: () => ({ path: '/account' }) }))
vi.mock('../services/session', () => ({ signOut: vi.fn() }))
vi.mock('../services/account-api', () => ({
  accountsApi: {
    me: vi.fn(),
    printers: vi.fn().mockResolvedValue([]),
    images: vi.fn().mockResolvedValue({}),
    preferences: vi.fn().mockResolvedValue({})
  },
  isUnauthorized: (e: unknown) => e === 401,
  redirectToSignIn: () => false,
  ApiProblem: class {}
}))

const open = () => mount(AccountShell, {
  attachTo: document.body,
  stubs: {
    'router-link': true,
    'router-view': true,
    AButton: true,
    AErrorCard: true,
    AIcon: true,
    AToast: true,
    AccountBand: true,
    AccountReauthDialog: true
  }
})
const find = (key: string) => document.querySelector<HTMLElement>(`[data-tid="${key}"]`)!
const settle = async () => { await Promise.resolve(); await Vue.nextTick() }
afterEach(() => { vi.clearAllMocks(); document.body.replaceChildren() })

it('changes from pending to an ordinary account and reacts to a late picture', async () => {
  vi.mocked(accountsApi.me).mockResolvedValueOnce({ account: { id: '1', name: 'Demo', email: '' } })
  let picture!: (value: { picture: string }) => void
  vi.mocked(accountsApi.images).mockReturnValueOnce(new Promise(resolve => { picture = resolve }))
  const shell = open()
  expect(find('account')).toBeNull()
  expect(find('topbar-sign-in')).toBeNull()
  expect(find('suite-selector').textContent).toBe('MUON3D Account')
  await settle()
  find('suite-selector').click()
  expect(find('suite-item-account')).toBeNull()
  expect(find('suite-item-admin')).toBeNull()
  expect(find('suite-item-control').getAttribute('href')).toBe('https://control.muon3d.com/')
  find('account').click()
  expect(find('account-card-name').textContent).toBe('Demo')
  expect(find('account-settings').getAttribute('href')).toBe('/account/profile')
  expect(find('account-profile').getAttribute('href')).toBe('/account')
  expect(find('account-models').getAttribute('href')).toBe('https://library.muon3d.com/library/all')
  picture({ picture: '/demo.webp' })
  await settle()
  expect(find('account-face').querySelector('img')?.getAttribute('src')).toBe('/demo.webp')
  find('account-sign-out').click()
  expect(signOut).toHaveBeenCalledOnce()
  shell.destroy()
})

it('uses explicit staff roles ahead of a legacy role on the accounts host', async () => {
  vi.mocked(accountsApi.me).mockResolvedValueOnce({ account: { id: '1', name: '', email: '', staff_role: 'admin' }, staff_roles: ['observer'] })
  const shell = open()
  await settle()
  find('suite-selector').click()
  expect(find('suite-item-observability')).not.toBeNull()
  expect(find('suite-item-admin')).not.toBeNull()
  expect(find('suite-item-fleet')).toBeNull()
  shell.destroy()
})

it('shows sign in after a refused read, with no stale account controls', async () => {
  vi.mocked(accountsApi.me).mockRejectedValueOnce(401)
  const shell = open()
  await settle()
  expect(find('topbar-sign-in').textContent).toBe('Sign in')
  expect(find('account')).toBeNull()
  shell.destroy()
})

it('recognises the legacy role at the top level of a session without a roles array', async () => {
  vi.mocked(accountsApi.me).mockResolvedValueOnce({ account: { id: '1', name: '', email: '' }, staff_role: 'moderator' })
  const shell = open()
  await settle()
  find('suite-selector').click()
  expect(find('suite-item-admin')).not.toBeNull()
  expect(find('suite-item-observability')).toBeNull()
  expect(find('suite-item-fleet')).toBeNull()
  shell.destroy()
})

it('uses uploaded JPEGs on both faces and restores the initials if decoding fails', async () => {
  const picture = 'data:image/jpeg;base64,/9j/2Q=='
  vi.mocked(accountsApi.me).mockResolvedValueOnce({ account: { id: '1', name: 'Test User', email: '' } })
  let givePicture!: (images: { picture: string }) => void
  vi.mocked(accountsApi.images).mockReturnValueOnce(new Promise(resolve => { givePicture = resolve }))
  const shell = open()
  await settle()
  expect(accountsApi.images).toHaveBeenCalledOnce()
  givePicture({ picture })
  await settle()
  find('account').click()
  for (const id of ['account-face', 'account-card']) {
    const face = find(id).querySelector('img')
    expect(face?.getAttribute('src')).toBe(picture)
    expect(face?.getAttribute('referrerpolicy')).toBe('no-referrer')
    const holder = face!.parentElement!
    face!.dispatchEvent(new Event('error'))
    expect(find(id).contains(holder)).toBe(true)
    expect(holder.textContent).toBe('T')
    expect(find(id).querySelector('img')).toBeNull()
  }
  shell.destroy()
})

it.each([
  { staff_suspended: true },
  { deletion: { requested_at: 1, delete_after: 2 } }
])('suppresses staff products for an inactive account despite stale role hints (%j)', async inactive => {
  const account = { id: '1', name: '', email: '', staff_role: 'admin', ...inactive }
  vi.mocked(accountsApi.me).mockResolvedValueOnce({ account, staff_roles: ['staff'] })
  const shell = open()
  await settle()
  find('suite-selector').click()
  expect(document.querySelectorAll('.suite-menu [role="menuitem"]')).toHaveLength(5)
  expect(find('suite-item-control')).not.toBeNull()
  expect(find('suite-item-admin')).toBeNull()
  expect(find('account')).not.toBeNull()
  shell.destroy()
})
