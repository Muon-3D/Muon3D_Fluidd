import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { noteStopPressed } from '@/services/print-start/interrupt'
import CloudAccountMenu from '@/components/muon-cloud/CloudAccountMenu.vue'
import { closeOnStop, STOP_HOLD_MS } from '../close-on-stop'

/** A press on the layer's own stop: it sends, then tells the layer. */
const ownPress = async (hold: () => void) => {
  noteStopPressed()
  hold()
  await Promise.resolve()
}
const elsewhere = async () => {
  noteStopPressed()
  await Promise.resolve()
}

const touch = (type: string, on: Element[]) => {
  const event = new Event(type, { bubbles: true })
  Object.defineProperty(event, 'touches', { value: on.map(target => ({ target })) })
  document.body.dispatchEvent(event)
}

function layer (close: () => void = () => {}) {
  const open = ref(true)
  const scope = effectScope()
  const closed = vi.fn(() => {
    open.value = false
    close()
  })
  const hold = scope.run(() => closeOnStop(() => open.value, closed))!
  return { open, closed, hold, stop: () => scope.stop() }
}

describe('close-on-stop', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => {
    touch('touchend', [])
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('closes a layer 600 ms after the last press on its own stop', async () => {
    const { closed, hold, stop } = layer()
    await ownPress(hold)
    vi.advanceTimersByTime(STOP_HOLD_MS - 1)
    await ownPress(hold)
    vi.advanceTimersByTime(STOP_HOLD_MS - 1)
    expect(closed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(closed).toHaveBeenCalledOnce()
    stop()
  })

  it('closes another layer at once, but not the one that was pressed in', async () => {
    const pressed = layer()
    const other = layer()
    noteStopPressed()
    pressed.hold()
    await Promise.resolve()
    expect(other.closed).toHaveBeenCalledOnce()
    await elsewhere()
    expect(pressed.closed).not.toHaveBeenCalled()
    pressed.stop()
    other.stop()
  })

  it('leaves a layer alone while a finger is on a stop row', async () => {
    const { closed, stop } = layer()
    const row = document.body.appendChild(document.createElement('button'))
    row.setAttribute('data-stop-row', '')
    touch('touchstart', [row])
    await elsewhere()
    expect(closed).not.toHaveBeenCalled()
    touch('touchend', [])
    await elsewhere()
    expect(closed).toHaveBeenCalledOnce()
    row.remove()
    stop()
  })

  it('does nothing later to a layer closed by hand, also opened again', async () => {
    const { open, closed, hold, stop } = layer()
    await ownPress(hold)
    open.value = false
    await nextTick()
    open.value = true
    await nextTick()
    vi.advanceTimersByTime(STOP_HOLD_MS * 2)
    expect(closed).not.toHaveBeenCalled()
    stop()
  })

  it('reports a close that throws, and throws at nobody', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { hold, stop } = layer(() => { throw new Error('close failed') })
    await ownPress(hold)
    expect(() => vi.advanceTimersByTime(STOP_HOLD_MS)).not.toThrow()
    expect(report).toHaveBeenCalledOnce()
    stop()
  })
})

describe('the signed-out account menu', () => {
  it('does not close itself at a press of its stop: it sends each time, and says it was pressed', () => {
    const send = vi.fn(() => Promise.resolve())
    const vm = { menu: true, holdOpen: vi.fn(), aimStop: () => Object.assign(send, { printer: 'Oak' }) }
    const shot = (CloudAccountMenu as any).options.methods.aim.call(vm)
    shot()
    shot()
    expect(send).toHaveBeenCalledTimes(2)
    expect(vm.holdOpen).toHaveBeenCalledTimes(2)
    expect(vm.menu).toBe(true)
  })
})
