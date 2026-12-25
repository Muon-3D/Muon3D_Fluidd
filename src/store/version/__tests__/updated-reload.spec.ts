import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { dismissStop, stopState } from '@/services/control/emergency-stop'
import { actions } from '../actions'

vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))

const reload = vi.fn()
const told = (name: 'onUpdatedFluidd' | 'onUpdatedAll') => { (actions[name] as any)({}, {}) }

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('location', { ...window.location, reload }) })
afterEach(() => { dismissStop(); vi.unstubAllGlobals(); vi.clearAllMocks(); vi.useRealTimers() })

// KAN-13866: the printer says that it has updated itself, at any time.
it.each(['onUpdatedFluidd', 'onUpdatedAll'] as const)('%s: the page is loaded afresh only once a stop and its answer are over', async (name) => {
  stopState.phase = 'sending'
  told(name)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(reload).not.toHaveBeenCalled()
  dismissStop()
  await vi.advanceTimersByTimeAsync(250)
  expect(reload).toHaveBeenCalledOnce()
})

it.each(['onUpdatedFluidd', 'onUpdatedAll'] as const)('%s: at once with no stop, as before', (name) => {
  told(name)
  expect(reload).toHaveBeenCalledOnce()
})
