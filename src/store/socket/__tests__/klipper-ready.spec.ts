import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { actions } from '../actions'
import { SocketActions } from '@/api/socketActions'
import { askWhoTheSocketIs, forgetSocket } from '@/services/control/emergency-stop'
import { forgetRestarts, restartedSince } from '@/services/control/restarts'

// What Moonraker sends: "ready" also comes when only its own link to Klipper was lost, in the middle of a print.
const send = (...names: Array<'Ready' | 'Shutdown' | 'Disconnected'>) => {
  for (const name of names) (actions[`notifyKlippy${name}`] as () => Promise<void>)()
}
const before = Vue.$socket

beforeEach(async () => {
  vi.spyOn(SocketActions, 'serverInfo').mockImplementation(() => undefined as never)
  vi.spyOn(SocketActions, 'serverMuonIdentity').mockImplementation(async () => ({ endpoint_id: 'oak', name: 'Oak' }) as never)
  Vue.$socket = { connection: { readyState: 1 } } as never
  await askWhoTheSocketIs()
})

afterEach(() => {
  Vue.$socket = before
  forgetRestarts()
  vi.restoreAllMocks()
})

it('ready alone is no restart', () => {
  send('Ready')
  expect(restartedSince('oak', 0)).toBe(false)
})

it('the link to Klipper was lost and came back, as in the middle of a print: no restart', () => {
  send('Disconnected', 'Ready')
  expect(restartedSince('oak', 0)).toBe(false)
})

it('a shutdown, and then ready: a restart, once', () => {
  send('Shutdown', 'Disconnected', 'Ready')
  expect(restartedSince('oak', 0)).toBe(true)
  forgetRestarts()
  send('Disconnected', 'Ready')
  expect(restartedSince('oak', 0)).toBe(false)
})

it('the connection was opened anew after the shutdown: not known to be a restart', async () => {
  send('Shutdown')
  forgetSocket()
  await askWhoTheSocketIs()
  send('Ready')
  expect(restartedSince('oak', 0)).toBe(false)
})
