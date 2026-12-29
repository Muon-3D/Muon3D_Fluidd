import { describe, expect, it, vi } from 'vitest'
import Printers from '@/views/Printers.vue'

type QuickAction = (this: unknown, tile: unknown, action: 'pause' | 'resume' | 'start') => unknown
const onQuickAction = (Printers as unknown as { options: { methods: { onQuickAction: QuickAction } } }).options.methods.onQuickAction

// The flag-off tile card's Pause/Resume event is refused for a role that is not operator or owner (KAN-10019), whatever the button shows.
function run (role: string | null | undefined, action: 'pause' | 'resume' | 'start', cloud = true) {
  const control = vi.fn()
  const ctx = { socketConnected: true, printerPaused: true, control, pausePrint: vi.fn(), resumePrint: vi.fn(), openEntry: vi.fn(), $router: { push: vi.fn(() => Promise.resolve()) } }
  const tile = { state: action === 'resume' ? 'paused' : 'ready', entry: { active: 'cloud', ...(cloud ? { cloud: { id: 'hazel', role } } : {}) } }
  onQuickAction.call(ctx, tile, action)
  return { control, ctx }
}

describe('Printers onQuickAction role gate (KAN-10019)', () => {
  it.each([['pause', 'pausePrint'], ['resume', 'resumePrint']] as const)('runs %s for an operator and an owner', (action, fn) => {
    for (const role of ['operator', 'owner']) {
      const { control, ctx } = run(role, action)
      expect(control).toHaveBeenCalledWith(ctx[fn])
    }
  })

  it.each([['viewer'], [undefined], [null], [''], ['random']])('refuses pause and resume for role %s, fail-closed', (role) => {
    for (const action of ['pause', 'resume'] as const) {
      const { control, ctx } = run(role, action)
      expect(control).not.toHaveBeenCalled()
      expect(ctx.openEntry).not.toHaveBeenCalled()
    }
  })

  it('does not gate a non-cloud entry (LAN behaviour is unchanged)', () => {
    const { control } = run(undefined, 'pause', false)
    expect(control).toHaveBeenCalledTimes(1)
  })

  it('does not gate Start', () => {
    const { ctx } = run('viewer', 'start')
    expect(ctx.$router.push).toHaveBeenCalled()
  })
})

it('KAN-14835: a late Start event cannot open Jobs after the reading expires', () => {
  const openEntry = vi.fn()
  const $router = { push: vi.fn(() => Promise.resolve()) }
  for (const active of ['cloud', null]) {
    for (const state of ['ready', 'printing', 'paused']) {
      onQuickAction.call({ $router, openEntry }, { state, stale: true, entry: { active } }, 'start')
    }
  }
  expect(openEntry).not.toHaveBeenCalled()
  expect($router.push).not.toHaveBeenCalled()
})

it('KAN-14835: a pending open or a last reading cannot dispatch quick Resume', () => {
  for (const [state, stale, openingKey] of [['paused', true, null], ['ready', false, null], ['paused', false, 'p']] as const) {
    const control = vi.fn()
    onQuickAction.call({ control, openingKey }, { key: 'p', state, stale, entry: { active: 'local' } }, 'resume')
    expect(control).not.toHaveBeenCalled()
  }
})
