import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { ownAvatar } from '@/services/account/avatar'
import SignOut from '../SignOut.vue'

vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { ready: true, account: { id: 'fixture', name: 'Sample', email: 'sample@example.test' }, printers: [] }
}))
vi.mock('@/services/account/state', () => ({
  accountState: { sessions: [] }, loadSessions: async () => {}, describe: (error: Error) => error.message
}))
const signOutNow = vi.hoisted(() => vi.fn())
const endEverySession = vi.hoisted(() => vi.fn())
vi.mock('@/services/account/sign-out', () => ({ signOutNow, endEverySession }))

afterEach(() => { vi.clearAllMocks() })

it('keeps a bookmarked sign-out page safe to load and puts other devices in account settings', async () => {
  const router = { replace: vi.fn(async () => {}), back: vi.fn() }
  const w = mount(SignOut, {
    attachTo: document.body,
    mocks: { $router: router },
    stubs: { 'frame-icon': true, 'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' } }
  })
  expect(signOutNow).not.toHaveBeenCalled()
  expect(w.find('[data-tid="sign-out-everywhere"]').exists()).toBe(false)
  expect(w.find('a[href="/account/sessions"]').exists()).toBe(true)
  const header = w.get('header[data-muon-bar=control]')
  expect(header.get('[data-tid=suite-selector]').text()).toContain('Control')
  await header.get('[data-tid=account]').trigger('click')
  expect(header.get('[data-tid=account-card-name]').text()).toBe('Sample')
  expect(header.get('[data-tid=account-profile]').attributes('href')).toBe('https://accounts.muon3d.com/account')
  expect(header.get('[data-tid=account-models]').exists()).toBe(true)
  expect(header.get('[data-tid=account-printers]').exists()).toBe(true)
  await header.get('[data-tid=account-sign-out]').trigger('click')
  expect(signOutNow).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(w.get('[data-tid=sign-out-confirm]').element)
  await w.find('[data-tid="sign-out-confirm"]').trigger('click')
  expect(signOutNow).toHaveBeenCalledWith('browser', { router })
  expect(endEverySession).not.toHaveBeenCalled()
  w.destroy()
})

it('uses the existing session photo in both faces and drops it when the session clears', async () => {
  ownAvatar.url = 'blob:current'
  const w = mount(SignOut, {
    attachTo: document.body,
    mocks: { $router: { replace: vi.fn(), back: vi.fn() } },
    stubs: { 'frame-icon': true, 'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' } }
  })
  try {
    const header = w.get('[data-muon-bar=control]')
    expect(header.get('[data-tid=account-face] img').attributes('src')).toBe('blob:current')
    await header.get('[data-tid=account]').trigger('click')
    expect(header.get('[data-tid=account-card] img').attributes('src')).toBe('blob:current')
    ownAvatar.url = null
    await w.vm.$nextTick()
    expect(header.find('img').exists()).toBe(false)
    expect(header.get('[data-tid=account-face]').text()).toBe('S')
    expect(signOutNow).not.toHaveBeenCalled()
  } finally {
    ownAvatar.url = null
    w.destroy()
  }
})
