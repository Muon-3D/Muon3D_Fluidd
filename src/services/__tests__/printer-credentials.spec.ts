import { afterEach, expect, it, vi } from 'vitest'
import { allowsCredentials, scrubPrinterCredentials } from '../printer-credentials'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

it('clears only credential keys across printers and slicer on plain HTTP', () => {
  vi.stubGlobal('location', new URL('http://printer.local'))
  for (const key of ['user-token-', 'refresh-token-' + 'a'.repeat(32), 'theme']) localStorage.setItem(key, 'fixture')
  for (const key of ['muon3d.foreign.secret.test', 'muon.slice.sign-in', 'muon3d-web-slicer:sign-in-answer', 'state']) sessionStorage.setItem(key, 'fixture')
  expect(allowsCredentials()).toBe(false)
  scrubPrinterCredentials()
  expect(Object.keys(localStorage)).toEqual(['theme'])
  expect(Object.keys(sessionStorage)).toEqual(['state'])
})

it.each(['https://printer.local', 'http://localhost', 'http://127.0.0.1', 'http://[::1]'])('preserves secure contexts at %s', origin => {
  vi.stubGlobal('location', new URL(origin))
  sessionStorage.setItem('muon.slice.sign-in', 'fixture')
  scrubPrinterCredentials()
  expect(sessionStorage.length).toBe(1)
})
