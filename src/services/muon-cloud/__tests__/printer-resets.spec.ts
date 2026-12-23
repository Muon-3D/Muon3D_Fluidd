import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { Globals } from '@/globals'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { printersPage } from '@/services/printers-page/model'
import { cloudApi } from '../api'
import { localSession } from '../local-session'
import { forgetUnlinkedPrinter } from '../activate'
import { printerDirectory } from '../directory'
import { cloudState, onPrinterUnlinked, refreshPrinters } from '../state'
import { homeCardActions } from '@/components/printers/HomeCard.vue'

const id = 'f1f6920f'.repeat(8)
const account = { id: 'owner', name: 'Owner', email: 'owner@example.test', created_at: 1 }
const printer = { id, name: 'Newt', model: 'M1', version: '1', linked_at: 1, last_seen: 1, online: false, online_since: null, shared: false }
const reset = { printer_id: id, was_reset: true, reset_at: 10 }
// Saved long before the reset note (reset_at is in seconds, savedAt in milliseconds).
const saved = { name: 'Newt', endpointId: id, apiUrl: 'http://newt.local', socketUrl: 'ws://newt.local', active: false, savedAt: 1000 }
const save = () => store.commit('config/setSaveInstance', saved)
const instances = () => JSON.parse(localStorage.getItem(Globals.LOCAL_INSTANCES_STORAGE_KEY) ?? '[]')

beforeEach(() => {
  localStorage.clear()
  cloudState.account = account
  cloudState.printers = []
  onPrinterUnlinked(forgetUnlinkedPrinter)
  save()
  vi.spyOn(cloudApi, 'printers').mockResolvedValue({ printers: [], resets: [reset] })
  vi.spyOn(cloudApi, 'unlinkPrinter').mockRejectedValue(new Error('No DELETE on a reset'))
})
afterEach(() => {
  expect(cloudApi.unlinkPrinter).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  cloudState.account = null
  cloudState.printers = []
  localStorage.clear()
  onPrinterUnlinked(() => {})
})

it.each([false, true])('drops the old save on first refresh and offers setup on rediscovery, network visible = %s', async visible => {
  await refreshPrinters()
  expect(instances()).toEqual([])
  const nearby: NearbyPrinter = {
    deviceId: 'newt',
    device: {} as NearbyPrinter['device'],
    localName: 'heron',
    display: 'Heron',
    endpointId: id,
    advert: { unclaimed: true, busy: false, endpointPrefix: id.slice(0, 16) },
    heardAt: Date.now()
  }
  const directory = printerDirectory({
    account: cloudState.printers,
    saved: store.state.config.instances,
    email: account.email,
    status: {},
    activeCloudId: null,
    local: null,
    found: [],
    nearby: [nearby],
    searching: false,
    cloudNearby: visible ? [{ printerId: id, linked: false, model: 'M1', name: 'Heron', localAddrs: [] }] : []
  })
  const page = printersPage({ directory, groups: [], status: {}, activeJob: null, signedIn: true })
  expect(page.counts.printers).toBe(0)
  expect(page.found).toHaveLength(1)
  expect(page.found[0]).toMatchObject({ name: 'Heron', state: 'new', entry: { section: 'found', row: { action: 'set-up' } } })
})

it('handles an explicit retry and does not keep deleting a later local save', async () => {
  const view = { account, gone: false, cloudListProblem: { code: 'offline' } }
  await homeCardActions.retryCloudPrinters(view, account)
  expect(view.cloudListProblem).toBeNull()
  expect(instances()).toEqual([])
  save()
  await refreshPrinters()
  expect(instances()).toEqual([saved])
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [], resets: [{ ...reset, reset_at: 30 }] })
  await refreshPrinters()
  expect(instances()).toEqual([])
})

it('keeps a current relink even if the old note remains', async () => {
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [{ ...printer, linked_at: 11 }], resets: [reset] })
  await refreshPrinters()
  expect(instances()).toEqual([saved])
  expect(cloudState.printers[0].linked_at).toBe(11)
})

it('never forgets an independent save on a lost share, invalid note or failed fetch', async () => {
  cloudState.printers = [{ ...printer, shared: true }]
  vi.mocked(cloudApi.printers).mockRejectedValueOnce(new Error()).mockResolvedValueOnce({
    printers: [], resets: [{ ...reset, was_reset: false }, { ...reset, printer_id: 'different' }]
  })
  await refreshPrinters()
  expect(instances()).toEqual([saved])
  await refreshPrinters()
  expect(instances()).toEqual([saved])
})

it('does not apply a late reset or the previous account’s history to another account', async () => {
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [printer] })
  await refreshPrinters()
  const pending = refreshPrinters()
  cloudState.account = { ...account, id: 'other' }
  cloudState.printers = []
  await pending
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [] })
  await refreshPrinters()
  expect(instances()).toEqual([saved])
})

it('ignores a stale reset response after a newer relink response', async () => {
  let finish!: () => void
  vi.mocked(cloudApi.printers)
    .mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ printers: [], resets: [reset] }) }))
    .mockResolvedValueOnce({ printers: [printer] })
  const pending = refreshPrinters()
  await refreshPrinters()
  finish()
  await pending
  expect(instances()).toEqual([saved])
  expect(cloudState.printers).toEqual([printer])
})

it('keeps a printer saved after the reset note, and its live local session', async () => {
  const later = { ...saved, savedAt: 20_000 }
  localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([]))
  store.commit('config/setSaveInstance', later)
  const close = vi.fn()
  ;(Vue as unknown as { $socket: { close: () => void } }).$socket = { close }
  store.commit('config/setInitApiConfig', { apiUrl: later.apiUrl, socketUrl: later.socketUrl, authKey: '' })
  await refreshPrinters()
  expect(instances().map((i: { endpointId: string }) => i.endpointId)).toEqual([id])
  expect(close).not.toHaveBeenCalled()
  expect(store.state.config.apiUrl).toBe(later.apiUrl)
})

it('forgets only the entries older than the note when two saves share the printer', async () => {
  localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([
    { ...saved, savedAt: 1000 },
    { ...saved, apiUrl: 'http://newt-new.local', savedAt: 20_000 }
  ]))
  store.commit('config/setInitInstances', { apiConfig: { apiUrl: '', socketUrl: '', authKey: '' }, hostConfig: {}, uiSettings: {} } as never)
  await refreshPrinters()
  expect(instances().map((i: { apiUrl: string }) => i.apiUrl)).toEqual(['http://newt-new.local'])
})

it('keeps a save made after the note even when this account owned the printer', async () => {
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [printer] })
  await refreshPrinters()
  const close = vi.fn()
  ;(Vue as unknown as { $socket: { close: () => void } }).$socket = { close }
  localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([]))
  store.commit('config/setSaveInstance', { ...saved, savedAt: 20_000 })
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [], resets: [reset] })
  await refreshPrinters()
  expect(instances()).toHaveLength(1)
  expect(close).not.toHaveBeenCalled()
})

it('never cuts another printer\'s session that shares the old save\'s address', async () => {
  const close = vi.fn()
  ;(Vue as unknown as { $socket: { close: () => void } }).$socket = { close }
  store.commit('config/setInitApiConfig', { apiUrl: saved.apiUrl, socketUrl: saved.socketUrl, authKey: '' })
  const { localSession } = await import('../local-session')
  localSession.instance = { ...saved, endpointId: 'other-printer', savedAt: 20_000 } as never
  try {
    await refreshPrinters()
    expect(close).not.toHaveBeenCalled()
    expect(store.state.config.apiUrl).toBe(saved.apiUrl)
  } finally { localSession.instance = null }
})

it('a reset note forgets an old unstamped save but never closes a live session', async () => {
  localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([]))
  // An old save from before saves were stamped.
  const { savedAt, ...legacy } = saved
  expect(savedAt).toBe(1000)
  localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([legacy]))
  store.commit('config/setInitInstances', { apiConfig: { apiUrl: saved.apiUrl, socketUrl: saved.socketUrl, authKey: '' } } as never)
  const close = vi.fn()
  ;(Vue as unknown as { $socket: { close: () => void } }).$socket = { close }
  store.commit('config/setInitApiConfig', { apiUrl: saved.apiUrl, socketUrl: saved.socketUrl, authKey: '' })
  await refreshPrinters()
  expect(instances()).toEqual([])
  expect(close).not.toHaveBeenCalled()
  expect(store.state.config.apiUrl).toBe(saved.apiUrl)
  localSession.instance = null
})

it('never forgets a save or closes a session because an owned printer is missing from a list', async () => {
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [printer] })
  await refreshPrinters()
  const close = vi.fn()
  ;(Vue as unknown as { $socket: { close: () => void } }).$socket = { close }
  store.commit('config/setInitApiConfig', { apiUrl: saved.apiUrl, socketUrl: saved.socketUrl, authKey: '' })
  vi.mocked(cloudApi.printers).mockResolvedValueOnce({ printers: [] })
  await refreshPrinters()
  expect(instances()).toEqual([saved])
  expect(close).not.toHaveBeenCalled()
  expect(store.state.config.apiUrl).toBe(saved.apiUrl)
})

it('keeps a Bluetooth-only name saved after the note when the note is processed again after a sign-out', async () => {
  const { rememberBluetoothOnly, bluetoothOnly } = await import('../state')
  rememberBluetoothOnly(id, 'Newt')
  await refreshPrinters()
  expect(id in bluetoothOnly.names).toBe(true)
})
