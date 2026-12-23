import { mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import SignOut from '../views/SignOut.vue'
import { signOut } from '../services/session'

vi.mock('../services/session', () => ({ signOut: vi.fn() }))

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const open = () => mount(SignOut, {
  stubs: { AuthLayout: { template: '<main><slot /></main>' }, 'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' } }
})

beforeEach(() => { vi.mocked(signOut).mockReset().mockResolvedValue(undefined) })

it('asks first: opening the page signs nobody out', async () => {
  const page = open()
  await flush()
  expect(page.find('h1').text()).toBe('Sign out of Muon3D in this browser?')
  expect(page.find('[data-tid="sign-out-stay"]').attributes('href')).toBe('/account')
  expect(signOut).not.toHaveBeenCalled()
  page.destroy()
})

it('signs out once for the button', async () => {
  const page = open()
  const button = page.find('[data-tid="sign-out-confirm"]')
  await button.trigger('click')
  await button.trigger('click')
  expect(signOut).toHaveBeenCalledTimes(1)
  page.destroy()
})

it('says that the person is still signed in when it fails, and can be tried again', async () => {
  vi.mocked(signOut).mockRejectedValueOnce(new Error('no answer'))
  const page = open()
  await page.find('[data-tid="sign-out-confirm"]').trigger('click')
  await flush()
  expect(page.text()).toContain('You are still signed in. Try again.')
  await page.find('[data-tid="sign-out-confirm"]').trigger('click')
  expect(signOut).toHaveBeenCalledTimes(2)
  page.destroy()
})
