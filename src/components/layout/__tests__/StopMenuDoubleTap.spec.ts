import { describe, expect, it, vi } from 'vitest'
import StopMenu from '../StopMenu.vue'
import CloudAccountMenu from '@/components/muon-cloud/CloudAccountMenu.vue'

const guards = {
  'the stop\'s own menu': (StopMenu as any).options.methods,
  'the signed-out account menu': (CloudAccountMenu as any).options.methods
}
const click = (x: number, y: number, detail = 1) => ({ detail, clientX: x, clientY: y, stopPropagation: vi.fn(), preventDefault: vi.fn() })

describe.each(Object.entries(guards))('KAN-13215 %s over its own button', (_name, methods) => {
  const opened = () => ({ opened: { at: Date.now(), x: 100, y: 20 } })

  it('drops the second half of the opening double tap', () => {
    const second = click(103, 22, 2)
    methods.guard.call(opened(), second)
    expect(second.stopPropagation).toHaveBeenCalled()
  })

  it('takes a later press, a press elsewhere, and a key', () => {
    for (const [context, event] of [
      [{ opened: { at: Date.now() - 600, x: 100, y: 20 } }, click(100, 20)],
      [opened(), click(100, 80)],
      [opened(), click(100, 20, 0)]
    ] as const) {
      methods.guard.call(context, event)
      expect(event.stopPropagation).not.toHaveBeenCalled()
    }
  })
})
