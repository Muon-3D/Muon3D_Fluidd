/**
 * The third review of #911: a printer left for its page to open, saved with an upper-case id, stays the STOP's target.
 *
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { afterEach, expect, it, vi } from 'vitest'
import store from '@/store'
import { Globals } from '@/globals'
import { getApiConfig } from '@/init'
import { deferred } from '@/services/muon-cloud/deferred-open'
import { stopRoutes } from '@/services/control/stop-ways'

const id = 'ab'.repeat(32)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const saved = { name: 'Newt', endpointId: id, active: false, savedAt: 1000 }

afterEach(() => {
  deferred.printer = null
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('a deferred printer stored with an upper-case id is still the STOP\'s target', async () => {
  const hidden = { ...saved, active: true, endpointId: id.toUpperCase(), apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket` }
  localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify([hidden]))
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no answer') }))
  const config = await getApiConfig({ endpoints: [], hosted: true, blacklist: [] } as never)
  expect(config.apiUrl).toBe('')
  store.commit('config/setInitInstances', { apiConfig: config, hostConfig: {}, apiConnected: false } as never)
  store.commit('config/setInitApiConfig', { apiUrl: '', socketUrl: '', authKey: '' })
  expect(stopRoutes.pagePrinter()).toMatchObject({ id })
})
