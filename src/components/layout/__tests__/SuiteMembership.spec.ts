import { mount } from '@vue/test-utils'
import Vue from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { cloudState } from '@/services/muon-cloud/state'
import { clearDeletion, deletionRevision, observeDeletion } from '@/services/muon-cloud/deletion'
import { announceAccount, SIGNED_OUT } from '@/services/muon-cloud/account-events'
import SuiteSelector from '../SuiteSelector.vue'

vi.mock('@/services/muon-cloud/state', async () => {
  const { default: Vue } = await import('vue')
  return { cloudState: Vue.observable({ account: null }) }
})
vi.mock('@/services/control/leaving-loses', () => ({ leavingLoses: () => '' }))

function session (id: string, legacy: string | null = null) {
  cloudState.account = { id, name: '', email: '', created_at: 1, staff_role: legacy }
  announceAccount({ signedIn: true, id, name: null })
}

afterEach(() => {
  announceAccount(SIGNED_OUT)
  cloudState.account = null
  clearDeletion()
})

function open () {
  const bar = mount(SuiteSelector, { mocks: { $route: { path: '/' } } })
  bar.element.querySelector('button')!.click()
  const offered = () => ['fleet', 'admin', 'observability'].filter(id => bar.find(`[data-tid=suite-item-${id}]`).exists())
  return { offered, close: () => bar.destroy() }
}

it('uses the current session read on first mount and drops revoked products while open', async () => {
  const account = { id: 'one' }
  observeDeletion('GET', '/v1/me', 200, { account, staff_roles: ['observer'] })
  session(account.id, 'admin')
  const menu = open()
  try {
    expect(menu.offered()).toEqual(['admin', 'observability'])
    observeDeletion('GET', '/v1/me', 200, { account, staff_roles: [], staff_role: 'admin' })
    await Vue.nextTick()
    expect(menu.offered()).toEqual([])
    observeDeletion('GET', '/v1/me', 200, { account, staff_roles: ['staff'] })
    await Vue.nextTick()
    expect(menu.offered()).toEqual(['fleet', 'admin', 'observability'])
    observeDeletion('GET', '/v1/me', 200, { account, staff_roles: 'staff' })
    await Vue.nextTick()
    expect(menu.offered()).toEqual([])
  } finally { menu.close() }
})

it('forgets the previous session and ignores stale responses, other people, failures and unrelated reads', async () => {
  const response = { account: { id: 'one' }, staff_roles: ['custodian'] }
  session('one')
  const menu = open()
  try {
    observeDeletion('GET', '/v1/me', 200, response)
    await Vue.nextTick()
    expect(menu.offered()).toContain('fleet')
    const old = deletionRevision()
    clearDeletion()
    announceAccount(SIGNED_OUT)
    session('one')
    await Vue.nextTick()
    expect(menu.offered()).toEqual([])
    observeDeletion('GET', '/v1/me', 200, response, old)
    observeDeletion('GET', '/v1/me', 403, response)
    observeDeletion('GET', '/v1/me/printers', 200, response)
    observeDeletion('GET', '/v1/me', 200, { ...response, account: { id: 'two' } })
    await Vue.nextTick()
    expect(menu.offered()).toEqual([])
    observeDeletion('GET', '/v1/me', 200, { account: { id: 'one' }, staff_role: 'moderator' })
    await Vue.nextTick()
    expect(menu.offered()).toEqual(['admin'])
  } finally { menu.close() }
})

it.each([
  { staff_suspended: true },
  { deletion: { requested_at: 1, delete_after: 2 } }
])('removes old and new staff hints on an inactive account read (%j)', async inactive => {
  session('one', 'admin')
  const menu = open()
  try {
    expect(menu.offered()).toEqual(['fleet', 'admin', 'observability'])
    observeDeletion('GET', '/v1/me', 200, { account: { id: 'one', ...inactive }, staff_roles: ['staff'], staff_role: 'admin' })
    await Vue.nextTick()
    expect(menu.offered()).toEqual([])
    observeDeletion('GET', '/v1/me', 200, { account: { id: 'one' }, staff_roles: ['observer'] })
    await Vue.nextTick()
    expect(menu.offered()).toEqual(['admin', 'observability'])
  } finally { menu.close() }
})
