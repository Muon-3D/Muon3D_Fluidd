import * as api from '../services/account-api'
import { expect, it, vi } from 'vitest'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import { memberPage, memberState } from './member-fixture'

vi.hoisted(() => vi.stubEnv('VITE_ACCOUNTS_PHONE_APPROVAL', 'false'))

it('omits approval controls and requests when the switch is off, even with a phone list', async () => {
  expect(Reflect.get(api, 'approverApi')).toBeUndefined()
  const state = memberState()
  state.phoneApproval = { now: () => Date.now(), approvers: [{ id: 'a', name: 'Phone A' }] }
  const { page } = await memberPage(AccountSecurityPage, state)
  expect(page.text()).toContain('Passkeys')
  expect(page.text()).not.toContain('Approve sign-ins in the app')
  expect(page.find('[data-tid="approvers-open"]').exists()).toBe(false)
  expect(state.seen.some(path => path.includes('/approvers'))).toBe(false)
})
