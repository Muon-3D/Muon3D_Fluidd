import { describe, expect, it, vi } from 'vitest'
import { accountsApi, type RememberedBrowser } from '../services/account-api'
import { toastState } from '../ui/toast'
import AccountSessionsPage from '../views/account/AccountSessionsPage.vue'
import { memberPage as mountMember, memberState, problem } from './member-fixture'
import { button, remembered } from './sign-in-fixture'

const list = '/v1/me/remembered-browsers'
const row = '[data-tid="remembered-browser"]'
const action = '[data-tid="forget-browser"]'
const sessions = '[data-tid="session-row"]'

type Preview = ReturnType<typeof memberState> & { rememberedBrowsers?: RememberedBrowser[] }

function memberPage (view: unknown, state: Preview = memberState(), intercept?: Parameters<typeof mountMember>[2]) {
  return mountMember(view, state, (path, init) => {
    const response = intercept?.(path, init)
    if (response || !state.rememberedBrowsers) return response
    if (path === list) return Response.json({ browsers: state.rememberedBrowsers })
    if (path.startsWith(list + '/') && init.method === 'DELETE') {
      state.seen.push('DELETE ' + path)
      const browser = state.rememberedBrowsers.find(row => row.id === decodeURIComponent(path.slice(list.length + 1)))
      if (!browser) return problem(404, 'missing')
      state.rememberedBrowsers = state.rememberedBrowsers.filter(row => row !== browser)
      if (browser.current) state.known = state.known.filter(row => row.email !== state.signedIn?.email)
      return new Response(null, { status: 204 })
    }
  })
}

function devices () {
  const state: Preview = memberState()
  state.sessions = [true, false].map((current, i) => ({
    id: 'session-' + i,
    current,
    device_label: i ? 'Safari on phone' : 'Chrome on Windows',
    kind: 'browser',
    created_at: 1234,
    last_used_at: 5678
  }))
  state.rememberedBrowsers = [
    { id: 'test/one', device_label: 'Chrome on Windows', current: true },
    { id: 'test/two', device_label: 'Safari on phone', current: false }
  ]
  state.known = [remembered(1, { email: state.signedIn!.email }), remembered(2)]
  return state
}

describe('Remembered on (6.3)', () => {
  it('forgets this account in only the selected browser and leaves every session open', async () => {
    const { page, calls, state, settle } = await memberPage(AccountSessionsPage, devices())
    expect(page.get('#sign-out').text()).toBe('Sign out everywhere else')
    expect(page.findAll(sessions)).toHaveLength(2)
    expect(page.findAll(row)).toHaveLength(2)
    expect(page.get(row).text()).toContain('This browser')
    expect(page.findAll(row).at(1).text()).not.toContain('This browser')
    const forget = page.get(action)
    await forget.trigger('click')
    expect(forget.attributes('aria-busy')).toBe('true')
    expect(page.findAll(action).at(1).attributes('aria-disabled')).toBe('true')
    await forget.trigger('click')
    await settle()
    expect(calls(list + '/test%2Fone')).toHaveLength(1)
    expect(calls(list + '/test%2Fone')[0].method).toBe('DELETE')
    expect(page.findAll(row)).toHaveLength(1)
    expect(page.get(row).text()).toContain('Safari on phone')
    expect(state.known.map(choice => choice.handle)).toEqual(['choice-2'])
    expect(state.sessions).toHaveLength(2)
    expect(state.loggedOut).toBe(0)
    expect(state.seen.filter(req => req.startsWith('DELETE'))).toEqual(['DELETE ' + list + '/test%2Fone'])
    await page.get(action).trigger('click')
    await settle()
    expect(page.text()).toContain('No browser remembers this account')
    expect(page.findAll(sessions)).toHaveLength(2)
  })

  it('distinguishes a missing list from a supported empty list', async () => {
    const state: Preview = memberState()
    const { page, context, settle } = await memberPage(AccountSessionsPage, state)
    expect(page.find('[data-tid="remembered-browsers-card"]').exists()).toBe(false)
    expect(page.find('[role="alert"]').exists()).toBe(false)
    expect(page.text()).not.toContain('No browser remembers this account')
    state.rememberedBrowsers = []
    context.reloadKey.value++
    await settle()
    expect(page.text()).toContain('No browser remembers this account')
    expect(page.text()).not.toContain('Remembered browsers are unavailable')
  })

  it('keeps the optional list hidden until the first successful response', async () => {
    let available = false
    const { page, context, settle } = await memberPage(AccountSessionsPage, devices(), path => {
      if (path === list && !available) return problem(500, 'try_again')
    })
    expect(page.find('[data-tid="remembered-browsers-card"]').exists()).toBe(false)
    expect(page.find('[role="alert"]').exists()).toBe(false)
    expect(page.findAll(sessions)).toHaveLength(2)
    available = true
    context.reloadKey.value++
    await settle()
    expect(page.findAll(row)).toHaveLength(2)
  })

  it('withdraws the browser actions quietly when only listing is available', async () => {
    const { page, state, settle } = await memberPage(AccountSessionsPage, devices(), path => {
      if (path.startsWith(list + '/')) return problem(405, 'unavailable')
    })
    await page.get(action).trigger('click')
    await settle()
    expect(page.find('[data-tid="remembered-browsers-card"]').exists()).toBe(false)
    expect(toastState.items).toHaveLength(0)
    expect(page.findAll(sessions)).toHaveLength(2)
    expect(state.known).toHaveLength(2)
  })

  it('can retry a browser list error without losing the devices or reloading them', async () => {
    let retry = true
    const { page, calls, settle, context } = await memberPage(AccountSessionsPage, devices(), path => {
      if (path === list && !retry) return problem(500, 'try_again')
    })
    expect(page.findAll(row)).toHaveLength(2)
    retry = false
    context.reloadKey.value++
    await settle()
    expect(page.get('[role="alert"]').text()).toContain('remembered browsers')
    expect(page.findAll(sessions)).toHaveLength(2)
    const loaded = calls('/v1/me/sessions').length
    retry = true
    await button(page, 'Try again').trigger('click')
    await settle()
    expect(page.findAll(row)).toHaveLength(2)
    expect(calls('/v1/me/sessions')).toHaveLength(loaded)
  })

  it('preserves the row on cancellation and on a refused removal', async () => {
    let status = 403
    const { page, context, settle } = await memberPage(AccountSessionsPage, devices(), path => {
      if (path.startsWith(list + '/')) return problem(status, 'retry', { reauth_required: true })
    })
    await page.get(action).trigger('click')
    await settle()
    expect(context.reauth.value.open).toBe(true)
    context.cancelReauth()
    await settle()
    expect(page.findAll(row)).toHaveLength(2)
    expect(toastState.items).toHaveLength(0)
    status = 500
    await page.get(action).trigger('click')
    await settle()
    expect(page.findAll(row)).toHaveLength(2)
    expect(toastState.items[0].kind).toBe('error')
    expect(page.get(action).attributes('aria-disabled')).toBeUndefined()
  })

  it('keeps the latest browser list when a previous request finishes later', async () => {
    let finish!: (list: RememberedBrowser[]) => void
    vi.spyOn(accountsApi, 'rememberedBrowsers').mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { page, context, settle } = await memberPage(AccountSessionsPage, devices())
    expect(page.text()).not.toContain('Loading remembered browsers')
    context.reloadKey.value++
    await settle()
    expect(page.findAll(row)).toHaveLength(2)
    finish([])
    await settle()
    expect(page.findAll(row)).toHaveLength(2)
  })

  it('rejects incomplete entries without presenting an action', async () => {
    const { page } = await memberPage(AccountSessionsPage, devices(), path => {
      if (path === list) return Response.json({ browsers: [{ id: '', device_label: 'Browser' }] })
    })
    expect(page.find('[role="alert"]').exists()).toBe(false)
    expect(page.find(action).exists()).toBe(false)
  })

  it('never applies a browser change while offline', async () => {
    const { page, state, context, settle } = await memberPage(AccountSessionsPage, devices())
    context.online.value = false
    await page.vm.$nextTick()
    expect(page.get(action).attributes('aria-disabled')).toBe('true')
    await page.get(action).trigger('click')
    await settle()
    expect(state.seen.filter(req => req.startsWith('DELETE'))).toHaveLength(0)
  })
})
