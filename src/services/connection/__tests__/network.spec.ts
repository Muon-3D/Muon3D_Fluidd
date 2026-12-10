import { afterEach, describe, expect, it, vi } from 'vitest'
import { deviceOffline, isNetworkError, networkState, noteNetworkAnswer, noteNetworkError, offlineLine, onNetworkBack } from '../network'
import { noteCloudReached } from '@/services/muon-cloud/outage'

afterEach(() => {
  window.dispatchEvent(new Event('online'))
  noteCloudReached()
})

describe('network state (KAN-9446)', () => {
  it('runs the listeners when the window says online, and not after they stop', () => {
    const fn = vi.fn()
    const stop = onNetworkBack(fn)
    window.dispatchEvent(new Event('offline'))
    expect(deviceOffline()).toBe(true)
    window.dispatchEvent(new Event('online'))
    expect(fn).toHaveBeenCalledTimes(1)
    expect(deviceOffline()).toBe(false)
    stop()
    window.dispatchEvent(new Event('online'))
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('a printer request error followed by an answer is NOT the network returning', () => {
    const fn = vi.fn()
    const stop = onNetworkBack(fn)
    noteNetworkError()
    noteNetworkError()
    noteNetworkAnswer()
    noteNetworkAnswer()
    expect(fn).not.toHaveBeenCalled()
    expect(deviceOffline()).toBe(false)
    stop()
  })

  it('a real offline then online fires exactly once, however many answers follow', () => {
    const fn = vi.fn()
    const stop = onNetworkBack(fn)
    window.dispatchEvent(new Event('offline'))
    noteNetworkError()
    noteNetworkAnswer()
    expect(fn).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('online'))
    noteNetworkAnswer()
    noteNetworkAnswer()
    expect(fn).toHaveBeenCalledTimes(1)
    stop()
  })

  it('the first answer after the device was offline counts when no online event came', () => {
    const fn = vi.fn()
    const stop = onNetworkBack(fn)
    window.dispatchEvent(new Event('offline'))
    networkState.online = true
    noteNetworkAnswer()
    noteNetworkAnswer()
    expect(fn).toHaveBeenCalledTimes(1)
    stop()
  })

  it('a failing printer on a network with the browser online is not "the device is offline"', () => {
    noteNetworkError()
    expect(deviceOffline()).toBe(false)
  })

  it('knows a network error from a printer that answered', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError({ isAxiosError: true, code: 'ERR_NETWORK', message: 'Network Error' })).toBe(true)
    expect(isNetworkError({ isAxiosError: true, response: { status: 500 }, message: 'x' })).toBe(false)
    expect(isNetworkError({ isAxiosError: true, code: 'ECONNABORTED', message: 'timeout' })).toBe(false)
  })

  it('says the device is offline, not the printer, in the words for the page it is on', () => {
    expect(offlineLine()).toBe('This device is offline')
  })
})
