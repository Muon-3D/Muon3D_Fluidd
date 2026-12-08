import { afterEach, describe, expect, it } from 'vitest'
import { forgetWifiCurrent, railWifiLine, setWifiCurrent, wifiCurrentState } from '../current'

describe('railWifiLine (KAN-9221)', () => {
  afterEach(() => forgetWifiCurrent())

  it('shows the Wi-Fi icon and the SSID the printer is on', () => {
    expect(railWifiLine(false, { ssid: 'Workshop', known: true })).toEqual({ icon: 'wifi', text: 'Workshop' })
  })

  it('shows the no-Wi-Fi icon and words when the printer is on no network', () => {
    expect(railWifiLine(false, { ssid: '', known: true })).toEqual({ icon: 'wifiOff', text: 'Not connected to Wi-Fi' })
    expect(railWifiLine(false, { ssid: '  ', known: true })).toEqual({ icon: 'wifiOff', text: 'Not connected to Wi-Fi' })
  })

  it('shows nothing while the answer is unknown, and nothing over a remote route', () => {
    expect(railWifiLine(false, { ssid: 'Workshop', known: false })).toBeNull()
    expect(railWifiLine(true, { ssid: 'Workshop', known: true })).toBeNull()
  })

  it('records an answer, and forgets it rather than showing a stale SSID', () => {
    setWifiCurrent(' Office ')
    expect(wifiCurrentState).toMatchObject({ ssid: 'Office', known: true })
    expect(railWifiLine(false)).toEqual({ icon: 'wifi', text: 'Office' })
    forgetWifiCurrent()
    expect(wifiCurrentState).toMatchObject({ ssid: '', known: false })
    expect(railWifiLine(false)).toBeNull()
  })
})
