import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventBus } from '@/eventBus'
import { orgState } from '@/services/org/active'
import type { OrgBrief } from '@/services/org/types'
import OrgSwitcher from '../OrgSwitcher.vue'

const active = vi.hoisted(() => ({ switchOrg: vi.fn(), loadActiveOrg: vi.fn(), resetTabOrg: vi.fn() }))
vi.mock('@/services/org/active', async () => {
  const Vue = (await import('vue')).default
  return {
    ...active,
    orgState: Vue.observable({ orgs: [] as unknown[], active: null as string | null, tab: null as string | null, error: null as unknown })
  }
})
vi.mock('@/services/flags', () => ({ orgConsoleEnabled: () => true, fleetOwnerEnabled: () => false }))

const brief = (id: string, name: string, extra: Partial<OrgBrief> = {}): OrgBrief =>
  ({ id, name, type: 'lab', my_role: { id: 'r', label: 'Member' }, console_access: false, ...extra })

const seed = (n: number, activeId: string | null = 'o0') => {
  orgState.orgs = Array.from({ length: n }, (_, i) => brief(`o${i}`, `Org ${i}`))
  orgState.active = activeId
}

const flash = vi.fn()
const frameIcon = { template: '<i />' }
const make = () => mount(OrgSwitcher, { stubs: { 'frame-icon': frameIcon } })

beforeEach(() => {
  orgState.orgs = []
  orgState.active = null
  orgState.tab = null
  orgState.error = null
  active.switchOrg.mockReset().mockResolvedValue(undefined)
  active.loadActiveOrg.mockReset()
  active.resetTabOrg.mockReset()
  flash.mockReset()
  EventBus.bus.$on('flashMessage', flash)
})

afterEach(() => {
  EventBus.bus.$off('flashMessage', flash)
})

describe('OrgSwitcher', () => {
  it('draws nothing with no organisations', () => {
    expect(make().find('[data-tid="org-switcher"]').exists()).toBe(false)
  })

  it('shows one organisation as a static row with no switching', () => {
    seed(1)
    const w = make()
    expect(w.find('[data-tid="org-row-static"]').text()).toContain('Org 0')
    expect(w.find('[data-tid="org-row-o0"]').exists()).toBe(false)
  })

  it('lists several, marks the active one and switches on a tap', async () => {
    seed(3)
    const w = make()
    expect(w.find('[data-tid="org-row-o0"]').attributes('aria-checked')).toBe('true')
    expect(w.find('[data-tid="org-row-o1"]').attributes('aria-checked')).toBe('false')
    await w.find('[data-tid="org-row-o1"]').trigger('click')
    await new Promise(resolve => setTimeout(resolve))
    expect(active.switchOrg).toHaveBeenCalledWith('o1', { tabOnly: false })
    expect(flash).toHaveBeenCalledWith(expect.objectContaining({ text: 'Switched to Org 1.', type: 'success' }))
  })

  it('"This tab only" switches without making it the default', async () => {
    seed(2)
    const w = make()
    await w.find('[data-tid="org-tab-only-o1"]').trigger('click')
    expect(active.switchOrg).toHaveBeenCalledWith('o1', { tabOnly: true })
  })

  it('a refused switch says so', async () => {
    seed(2)
    active.switchOrg.mockRejectedValue(new Error('no'))
    const w = make()
    await w.find('[data-tid="org-row-o1"]').trigger('click')
    await new Promise(resolve => setTimeout(resolve))
    expect(flash).toHaveBeenCalledWith(expect.objectContaining({ text: "Couldn't switch. Try again.", type: 'error' }))
  })

  it('refuses a suspended organisation', async () => {
    orgState.orgs = [brief('o0', 'Org 0'), brief('o1', 'Org 1', { status: 'suspended' })]
    orgState.active = 'o0'
    const w = make()
    expect(w.find('[data-tid="org-row-o1"]').text()).toContain('Suspended')
    await w.find('[data-tid="org-row-o1"]').trigger('click')
    expect(active.switchOrg).not.toHaveBeenCalled()
  })

  it('caps the list at five, keeps the active one in view, and expands with a search over seven', async () => {
    seed(9, 'o8')
    const w = make()
    expect(w.findAll('[data-tid^="org-row-o"]')).toHaveLength(5)
    expect(w.find('[data-tid="org-row-o8"]').exists()).toBe(true)
    expect(w.find('[data-tid="org-search"]').exists()).toBe(false)
    await w.find('[data-tid="org-all"]').trigger('click')
    expect(w.findAll('[data-tid^="org-row-o"]')).toHaveLength(9)
    await w.find('[data-tid="org-search"]').setValue('org 3')
    expect(w.findAll('[data-tid^="org-row-o"]')).toHaveLength(1)
  })

  it('shows the tab note and resets to the default', async () => {
    seed(2)
    orgState.tab = 'o1'
    const w = make()
    expect(w.find('[data-tid="org-tab-note"]').text()).toContain('This tab: Org 1')
    await w.find('[data-tid="org-tab-reset"]').trigger('click')
    expect(active.resetTabOrg).toHaveBeenCalled()
  })

  it('offers Retry after a failed load, but stays hidden when the console has no route yet', async () => {
    orgState.error = { status: 500 }
    const w = make()
    await w.find('[data-tid="org-retry"]').trigger('click')
    expect(active.loadActiveOrg).toHaveBeenCalledTimes(2)
    orgState.error = { status: 404 }
    expect(make().find('[data-tid="org-switcher"]').exists()).toBe(false)
  })
})
