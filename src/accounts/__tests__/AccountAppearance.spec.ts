import { mount, RouterLinkStub, type Wrapper } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { settled } from '../../../tests/unit/settled'
import AccountShell from '../views/account/AccountShell.vue'
import AccountProfilePage from '../views/account/AccountProfilePage.vue'
import { memberPage, memberState } from './member-fixture'
import { answer, button } from './sign-in-fixture'

vi.mock('vue-router/composables', () => ({
  useRoute: () => ({ path: '/account/profile', query: {} }), useRouter: () => ({ replace: vi.fn() })
}))

let shell: Wrapper<Vue>
afterEach(() => { shell?.destroy() })

async function open (staff_role?: string, staff_roles?: readonly string[]) {
  const state = memberState()
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    const response = answer(state, path, init)
    if (path === '/v1/me') return Response.json({ ...await response.json(), staff_role, staff_roles })
    return response
  })
  vi.stubGlobal('fetch', fetch)
  localStorage.setItem('muon.accounts.token', '•')
  shell = mount(AccountShell as unknown as ComponentOptions<Vue>, {
    attachTo: document.body, stubs: { RouterLink: RouterLinkStub, 'router-view': true, 'muon-scene': true }
  })
  await settled(fetch)
  return { state, fetch }
}

// A missing list means an older console. An explicit empty list revokes
// the old single role and must never put its staff links back on screen.
it.each([
  [undefined, undefined, []],
  ['staff', undefined, []],
  ['moderator', undefined, ['Admin']],
  ['admin', undefined, ['Fleet', 'Admin', 'Observability']],
  ['moderator', [], []],
  ['admin', [], []],
  ['admin', ['moderator'], ['Admin']],
  ['admin', ['observer'], ['Admin', 'Observability']],
  ['admin', ['staff'], ['Fleet', 'Admin', 'Observability']]
] as const)('uses the common product list and staff visibility for %s with %j', async (role, roles, more) => {
  await open(role, roles)
  const trigger = shell.get('[data-tid="suite-selector"]')
  await trigger.trigger('keydown', { key: 'ArrowDown', keyCode: 40 })
  const menu = shell.get('[data-tid="suite-menu"]')
  const links = menu.findAll('a')
  const expected = ['Print', 'Discover', 'Design', 'Slicer', 'Phone app', 'Store', ...more]
  expect(links.wrappers.map(link => link.get('.suite-menu__name').text())).toEqual(expected)
  expect(links.wrappers.map(link => link.attributes('data-tid'))).toEqual(expected.map(name => 'suite-item-' + (name === 'Phone app' ? 'app' : name === 'Print' ? 'control' : name.toLowerCase())))
  expect(shell.findAll('[data-tid="suite-selector"]')).toHaveLength(1)
  expect(links.wrappers.every(link => link.attributes('href')!.startsWith('https://'))).toBe(true)
  expect(document.activeElement).toBe(links.at(0).element)
  await menu.trigger('keydown', { key: 'End' })
  expect(document.activeElement).toBe(links.at(links.length - 1).element)
  await menu.trigger('keydown', { key: 'Escape' })
  expect(document.activeElement).toBe(trigger.element)
  expect(trigger.attributes('aria-expanded')).toBe('false')
})

it('removes the separate image section from Profile', async () => {
  const { page } = await memberPage(AccountProfilePage)
  expect(page.text()).not.toContain('Profile images')
  expect(page.find('input[type="file"]').exists()).toBe(false)
})

function imageTools () {
  const close = vi.fn()
  const drawImage = vi.fn()
  const bitmap = vi.fn(async () => ({ width: 1600, height: 900, close }))
  vi.stubGlobal('createImageBitmap', bitmap)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage, clearRect: vi.fn() } as unknown as CanvasRenderingContext2D)
  const jpeg = 'data:image/jpeg;base64,'
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(jpeg + '/9j/').mockReturnValueOnce(jpeg + 'x'.repeat(96001))
  return { close, drawImage, bitmap, encode }
}

it.each(['picture', 'banner'])('previews and adjusts the %s crop locally before sending just the bounded JPEG', async kind => {
  const { state, fetch } = await open()
  const { encode, bitmap, drawImage, close } = imageTools()
  const trigger = shell.get('[aria-label="Change profile ' + kind + '"]')
  expect(trigger.element.tagName).toBe('BUTTON')
  expect(trigger.find('svg').exists()).toBe(true)
  await trigger.trigger('click')
  const dialog = shell.get('[role="dialog"]')
  expect(dialog.text()).toContain('Choose your own')
  expect(dialog.text()).toContain('8 MB')
  expect(dialog.findAll('[data-tid="image-preset"]').length).toBe(6)
  const input = dialog.get('input[type="file"]')
  const choose = async (file: File) => {
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
    await input.trigger('change')
    await settled(bitmap)
  }
  await choose(new File(['x'], 'bad', { type: 'image/svg+xml' }))
  expect(dialog.get('[role="alert"]').text()).toContain('JPEG')
  expect(bitmap).not.toHaveBeenCalled()
  await choose(new File(['x'], 'test', { type: 'image/png' }))
  const canvas = dialog.get('canvas').element as HTMLCanvasElement
  expect([canvas.width, canvas.height]).toEqual(kind === 'picture' ? [256, 256] : [1200, 400])
  const before = drawImage.mock.calls.at(-1)
  await dialog.get('input[aria-label="Zoom"]').setValue('2')
  expect(drawImage.mock.calls.at(-1)![3]).toBeCloseTo(before![3] / 2)
  await dialog.get('input[aria-label="Horizontal position"]').setValue('0')
  expect(drawImage.mock.calls.at(-1)![1]).toBe(0)
  expect(state.uiPreferences).toEqual({})
  await button(shell, 'Save').trigger('click')
  await settled(fetch)
  expect(encode).toHaveBeenCalledTimes(2)
  expect(state.uiPreferences).toEqual({ [kind]: 'data:image/jpeg;base64,/9j/' })
  expect(shell.find('[role="dialog"]').exists()).toBe(false)
  expect(close).toHaveBeenCalledOnce()
  await trigger.trigger('click')
  await button(shell, 'Remove').trigger('click')
  await button(shell, 'Save').trigger('click')
  await settled(fetch)
  expect(state.uiPreferences).not.toHaveProperty(kind)
})

it('loads a bundled still, discards it on cancel and restores keyboard focus', async () => {
  await open()
  const { close, bitmap } = imageTools()
  const preset = vi.fn(async (url: string) => new Response(url, { headers: { 'Content-Type': 'image/webp' } }))
  vi.stubGlobal('fetch', preset)
  const trigger = shell.get('[aria-label="Change profile banner"]')
  ;(trigger.element as HTMLElement).focus()
  await trigger.trigger('click')
  await shell.get('[data-tid="image-preset"]').trigger('click')
  await settled(bitmap, preset)
  expect(preset.mock.calls[0][0]).toMatch(/^\/vendor\/muon3d-scenes\/stills\/.+\/banner-show-(light|dark)\.webp$/)
  expect(shell.find('canvas').exists()).toBe(true)
  await button(shell, 'Cancel').trigger('click')
  await settled(bitmap)
  expect(close).toHaveBeenCalledOnce()
  expect(preset).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(trigger.element)
})

it('does not save if the source or every encoded crop exceeds its limit', async () => {
  const { fetch, state } = await open()
  const { bitmap, encode } = imageTools()
  await shell.get('[aria-label="Change profile picture"]').trigger('click')
  const file = new File(['x'], 'test', { type: 'image/png' })
  const input = shell.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file] })
  Object.defineProperty(file, 'size', { value: 8 * 1024 * 1024 + 1, configurable: true })
  await input.trigger('change')
  expect(bitmap).not.toHaveBeenCalled()
  Object.defineProperty(file, 'size', { value: 8 * 1024 * 1024 })
  await input.trigger('change')
  await settled(bitmap)
  encode.mockReturnValue('data:image/jpeg;base64,' + 'x'.repeat(96001))
  await button(shell, 'Save').trigger('click')
  await settled(fetch)
  expect(shell.get('[role="alert"]').text()).toContain('too large')
  expect(state.uiPreferences).toEqual({})
  expect(fetch.mock.calls.some(([, init]) => init.method === 'PATCH')).toBe(false)
})

it('releases a late decode after cancellation and never displays it in a new editor', async () => {
  const { fetch } = await open()
  const { bitmap, close } = imageTools()
  let finish!: () => void
  bitmap.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ width: 300, height: 300, close })
  }))
  await shell.get('[aria-label="Change profile picture"]').trigger('click')
  const input = shell.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [new File(['x'], 'test', { type: 'image/jpeg' })] })
  await input.trigger('change')
  await button(shell, 'Cancel').trigger('click')
  await shell.get('[aria-label="Change profile banner"]').trigger('click')
  finish()
  await settled(bitmap, fetch)
  expect(close).toHaveBeenCalledOnce()
  expect(shell.find('canvas').exists()).toBe(false)
})

it('keeps focus in the picker until dismissal', async () => {
  await open()
  await shell.get('[aria-label="Change profile picture"]').trigger('click')
  await settled()
  const first = shell.get('[data-tid="image-preset"]')
  expect(document.activeElement).toBe(first.element)
  await first.trigger('keydown', { key: 'Tab', keyCode: 9, shiftKey: true })
  expect(document.activeElement).toBe(button(shell, 'Cancel').element)
})

it.each([409, 503])('responds to Keep my account returning %i without service text', async status => {
  const { accountsApi, ApiProblem } = await import('../services/account-api')
  const { toastState } = await import('../ui/toast')
  const { fetch } = await open()
  const previous = fetch.mock.calls.filter(([path]) => path === '/v1/me').length
  const cancel = vi.spyOn(accountsApi, 'cancelDeletion').mockRejectedValueOnce(new ApiProblem({
    status, title: 'fixture_title', code: 'fixture_code', detail: 'fixture_detail', ext: {}, request_id: null, retryAfterS: null
  }))
  try {
    await (shell.vm as Vue & { keepAccount(): Promise<void> }).keepAccount()
    await settled(fetch)
    expect(cancel).toHaveBeenCalledOnce()
    expect(toastState.items[0].text).toBe('Check your settings and try again.')
    expect(fetch.mock.calls.filter(([path]) => path === '/v1/me')).toHaveLength(previous + (status === 409 ? 1 : 0))
  } finally { cancel.mockRestore() }
})
