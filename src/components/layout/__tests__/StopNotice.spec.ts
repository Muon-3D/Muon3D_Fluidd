import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import StopNotice from '../StopNotice.vue'
import { stopState } from '@/services/control/emergency-stop'

const again = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/control/emergency-stop', async original => ({ ...await original<object>(), tryStopAgain: again }))

const show = (state: Partial<typeof stopState>) => {
  Object.assign(stopState, { printerName: 'Hazel', why: null, trying: false, otherPrinter: null, sentTo: '' }, state)
  return shallowMount(StopNotice)
}
const NOTICE = '[data-tid="stop-notice"]'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  stopState.phase = 'idle'
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('KAN-12607 what became of the stop', () => {
  it('shows nothing until a stop is pressed', () => {
    expect(show({ phase: 'idle' }).find(NOTICE).exists()).toBe(false)
  })

  it('says it is on its way, then that the printer stopped, and goes by itself', async () => {
    const w = show({ phase: 'sending' })
    expect(w.get(NOTICE).text()).toContain('Sending the stop to Hazel')
    expect(w.find('[data-tid="stop-try-again"]').exists()).toBe(false)
    stopState.phase = 'stopped'
    await w.vm.$nextTick()
    expect(w.get(NOTICE).text()).toContain('Stopped Hazel')
    vi.advanceTimersByTime(6000)
    await w.vm.$nextTick()
    expect(w.find(NOTICE).exists()).toBe(false)
  })

  it.each([
    ['unreachable', 'The stop did NOT reach Hazel'],
    ['unconfirmed', 'NOT confirmed: Hazel has not answered the stop'],
    ['refused', 'NOT stopped: Hazel did not take the stop']
  ] as const)('%s: loud, with what to do now and a Try again, and it stays', async (why, title) => {
    const w = show({ phase: 'failed', why })
    const notice = w.get(NOTICE)
    expect(notice.attributes('role')).toBe('alert')
    expect(notice.text()).toContain(title)
    expect(notice.text()).toContain(why === 'unconfirmed' ? 'Look at the printer, press stop again, or unplug it.' : "Use the printer's own screen, or switch it off.")
    expect(notice.text()).toContain('It will not be sent later.')
    await w.get('[data-tid="stop-try-again"]').trigger('click')
    expect(again).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(600_000)
    await w.vm.$nextTick()
    expect(w.find(NOTICE).exists()).toBe(true)
    await w.get('[data-tid="stop-close"]').trigger('click')
    expect(w.find(NOTICE).exists()).toBe(false)
  })

  it('names the printer that took the stop when it was a different one, and what to do about the one that was meant', () => {
    const text = show({ phase: 'failed', why: 'elsewhere', otherPrinter: 'Oak', trying: true }).get(NOTICE).text()
    expect(text).toContain('NOT stopped: the stop reached a different printer, not Hazel')
    expect(text).toContain("Oak is at Hazel's address now, and it took the stop. Treat Hazel as still running: use its own screen, or switch it off.")
    expect(text).not.toContain('Stopped Hazel')
    const both = show({ phase: 'stopped', otherPrinter: 'another printer' }).get(NOTICE).text()
    expect(both).toContain('Stopped Hazel')
    expect(both).toContain('Another printer, now at its old address, took the stop too.')
  })

  it.each([['Hazel', "it's Hazel"], ['the printer', 'which printer it is']])('names the address when nobody could say which printer took it (%s)', (printerName, what) => {
    const text = show({ phase: 'failed', why: 'unproven', printerName, sentTo: '192.0.2.7', trying: true }).get(NOTICE).text()
    expect(text).toContain(`NOT confirmed: sent to 192.0.2.7, which did not say ${what}`)
    expect(text).toContain("Stop it on the printer's screen, or unplug it.")
  })

  it('says when no printer is open, with nothing to try again', () => {
    const w = show({ phase: 'none' })
    expect(w.get(NOTICE).text()).toContain('No printer is open')
    expect(w.find('[data-tid="stop-try-again"]').exists()).toBe(false)
  })

  it('never says a stop will not be sent while it still may be', () => {
    const text = show({ phase: 'failed', why: 'unreachable', trying: true }).get(NOTICE).text()
    expect(text).toContain('Still trying')
    expect(text).not.toContain('will not be sent')
  })
})
