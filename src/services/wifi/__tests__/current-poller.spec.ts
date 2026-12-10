import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WIFI_CURRENT_POLL_MS, WIFI_CURRENT_SETTLE_MS, pollWifiCurrentOnce, startWifiCurrentPoll } from '../current-poller'
import { forgetWifiCurrent, setWifiCurrent, wifiCurrentState } from '../current'

const current = vi.fn()
vi.mock('@/aux_api/useAuxApi', () => ({
  useAuxApi: () => ({ wifi: { wifiCurrentWifiCurrentGet: current } })
}))

const getters = vi.hoisted(() => ({ 'socket/getConnectionState': true, 'protection/isLocked': false } as Record<string, boolean>))
vi.mock('@/store', () => ({
  default: { getters, state: { config: { apiUrl: 'http://printer' } }, watch: () => () => {} }
}))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null } }))
const discovery = vi.hoisted(() => ({ scanning: false }))
vi.mock('@/services/muon-cloud/discovery', () => ({ discoveryState: discovery }))

describe('the one current-network poll (KAN-9221)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    forgetWifiCurrent()
    getters['socket/getConnectionState'] = true
    getters['protection/isLocked'] = false
    discovery.scanning = false
    current.mockResolvedValue({ data: { ssid: 'Workshop' } })
  })

  it('asks the printer when nothing has answered', async () => {
    await pollWifiCurrentOnce()
    expect(current).toHaveBeenCalledTimes(1)
    expect(wifiCurrentState).toMatchObject({ ssid: 'Workshop', known: true })
  })

  it('does not ask while the Wi-Fi card\'s scan has just answered: one poller, not two', async () => {
    setWifiCurrent('Office')
    await pollWifiCurrentOnce()
    expect(current).not.toHaveBeenCalled()
    expect(wifiCurrentState.ssid).toBe('Office')
  })

  it('does not ask, and shows nothing, when network protection would refuse this browser', async () => {
    getters['protection/isLocked'] = true
    await pollWifiCurrentOnce()
    expect(current).not.toHaveBeenCalled()
    expect(wifiCurrentState.known).toBe(false)
  })

  it('after the first answer, does not ask while the printer search is running, and gives its request a timeout', async () => {
    vi.useFakeTimers()
    discovery.scanning = true
    await pollWifiCurrentOnce() // nothing known yet: the first answer is not held back
    expect(current).toHaveBeenCalledTimes(1)
    expect(current).toHaveBeenCalledWith(false, { timeout: 8000 })
    vi.setSystemTime(Date.now() + WIFI_CURRENT_POLL_MS)
    await pollWifiCurrentOnce() // known now: wait for the search to end
    expect(current).toHaveBeenCalledTimes(1)
    discovery.scanning = false
    await pollWifiCurrentOnce()
    expect(current).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it('waits for the line to settle before the first ask, then asks at the normal pace', async () => {
    vi.useFakeTimers()
    const stop = startWifiCurrentPoll()
    await vi.advanceTimersByTimeAsync(WIFI_CURRENT_SETTLE_MS - 1)
    expect(current).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(current).toHaveBeenCalledTimes(1)
    expect(current).toHaveBeenCalledWith(false, { timeout: 8000 })
    await vi.advanceTimersByTimeAsync(WIFI_CURRENT_POLL_MS)
    expect(current).toHaveBeenCalledTimes(2)
    stop()
    vi.useRealTimers()
  })
})
