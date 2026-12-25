import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bluetoothStep, bluetoothTimed, bluetoothWeight, errorWords, resetBluetoothTrace } from '../trace'

beforeEach(() => { resetBluetoothTrace(); sessionStorage.clear(); localStorage.clear() })
afterEach(() => { vi.restoreAllMocks(); resetBluetoothTrace(); localStorage.clear() })

it('says nothing unless it was asked for', async () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  bluetoothStep('chosen', 'muon-m1-maple-e5ca', true)
  expect(await bluetoothTimed('its service', Promise.resolve(7))).toBe(7)
  expect(info).not.toHaveBeenCalled()
})

it('gives each step with its time and the browser\'s own error, and no key, file name or query', async () => {
  localStorage.setItem('muon.ble.trace', '1')
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  bluetoothStep('chosen', 'muon-m1-maple-e5ca', true)
  await bluetoothTimed('its service', Promise.reject(new DOMException('GATT Server is disconnected.', 'NetworkError'))).catch(() => {})
  bluetoothWeight('answered', 'GET /server/files/gcodes/my secret part.gcode?x=1', 12)
  const text = info.mock.calls.map(c => String(c[0])).join('\n')
  expect(text).toMatch(/\[bluetooth\] +0 ms {2}chosen: muon-m1-maple-e5ca/)
  expect(text).toMatch(/its service: FAILED after \d+ ms: NetworkError GATT Server is disconnected\./)
  expect(text).not.toMatch(/secret|x=1/)
  expect(errorWords(new Error(`no path to ${'ab'.repeat(32)}`))).toBe('Error no path to …')
  expect((window as unknown as { muonBluetoothTrace: () => string }).muonBluetoothTrace()).toContain('chosen')
})
