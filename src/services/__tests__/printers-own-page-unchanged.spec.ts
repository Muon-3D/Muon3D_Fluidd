/**
 * @vitest-environment-options { "url": "http://192.168.137.177/" }
 *
 * KAN-12442: the guard on secrets is for the hosted https page only. Control served BY the printer over http (its own
 * address, its .local name, muon3d.local, the set-up hotspot) does all it did: first set-up sends the home Wi-Fi key,
 * and hotspot and Wi-Fi settings work. This spec passes on develop as it was before that guard, unchanged.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { CANARY, driveEverything, installDriver, resetDriver, sent } from './drive-printer-channels'

beforeAll(installDriver)
beforeEach(resetDriver)
afterEach(() => { vi.unstubAllGlobals() })

const PAGES = [
  ['its own address', 'http://192.168.137.177'],
  ['its .local name', 'http://muon-ferret-80ed.local'],
  ['muon3d.local, the offline page', 'http://muon3d.local'],
  ['its set-up hotspot', 'http://10.42.0.1']
] as const

it.each(PAGES)('Control served by the printer at %s', async (_name, origin) => {
  vi.stubGlobal('location', new URL(`${origin}/`))
  await driveEverything(origin)
  const carried = (part: string) => sent.some(s => s.includes(part) && s.includes(CANARY))
  // First-time set-up: the home Wi-Fi key.
  expect(carried('/server/muon/setup/network')).toBe(true)
  // Wi-Fi and hotspot settings.
  expect(carried('/server/aux/wifi/connect')).toBe(true)
  expect(carried('/server/aux/wifi/ap/change')).toBe(true)
  // The one-time token a socket or a download may need there.
  expect(sent.some(s => s.startsWith('ws-open') && s.includes(`?token=${CANARY}`))).toBe(true)
  expect(sent.some(s => s.startsWith('link') && s.includes(`&token=${CANARY}`))).toBe(true)
  expect(sent.some(s => s.startsWith('ws-send') && s.includes('printer.emergency_stop'))).toBe(true)
  // The sign-in form's own rule there, as it was: Control asks for no password on plain http.
  const { default: store } = await import('@/store')
  await expect(store.dispatch('auth/login', { username: 'u', password: CANARY, source: 'moonraker' })).rejects.toThrow('Open Muon3D Print over HTTPS to sign in.')
})
