/** KAN-12816 and KAN-12835: what Control asks of a printer open over WebTransport, and what it shows when refused. */
import Vue from 'vue'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventBus } from '@/eventBus'
import { HttpClientPlugin } from '@/plugins/httpClient'
import { httpClientActions } from '@/api/httpClientActions'
import { changeRefusalLine, parsePermissions, permissionsPath, switchPath } from '@/services/permissions/api'
import { missingDatabaseKey } from '@/services/overview/nudges'
import { actions as socketStore } from '@/store/socket/actions'
import { WT_API_URL } from '../origin'

const store = { state: { config: { apiUrl: WT_API_URL } }, dispatch: vi.fn(async () => false), commit: vi.fn() }
const emit = vi.fn(async (): Promise<unknown> => ({ namespace: 'fluidd', key: 'k', value: 1 }))
const sent: string[] = []

beforeEach(() => {
  HttpClientPlugin.install(Vue, { store: store as never })
  Vue.$socket = { emit } as never
  sent.length = 0
  emit.mockClear()
  Vue.$httpClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push(`${config.method} ${config.url}`)
    return { data: { result: {} }, status: 200, statusText: '', headers: {}, config }
  }
})
afterEach(() => { vi.restoreAllMocks() })

describe('over WebTransport', () => {
  beforeEach(() => { Vue.$httpClient.defaults.baseURL = WT_API_URL })

  it('writes, keyed reads and deletes go over the socket; a whole namespace is still read over HTTP', async () => {
    const read = await httpClientActions.serverDatabaseItemGet('fluidd', { params: { key: 'k' } })
    expect(read.data.result.value).toBe(1)
    await httpClientActions.serverDatabaseItemPost('fluidd', 'k', 2)
    await httpClientActions.serverDatabaseItemDelete('fluidd', 'k')
    await httpClientActions.serverDatabaseItemGet('fluidd')
    expect(emit.mock.calls.map(c => (c as unknown[])[0])).toEqual(['server.database.get_item', 'server.database.post_item', 'server.database.delete_item'])
    expect(sent).toEqual(['get /server/database/item?namespace=fluidd'])
  })

  it('a write the printer did not take is a failure', async () => {
    emit.mockResolvedValueOnce(undefined)
    await expect(httpClientActions.serverDatabaseItemPost('fluidd', 'k', 2)).rejects.toThrow()
  })

  it('permissions are asked of muon-link', () => {
    expect(permissionsPath(false)).toBe('/muon-link/permissions')
    expect(switchPath(false)).toBe('/muon-link/permissions/switch')
  })

  it('a refused read is not a toast', async () => {
    const toast = vi.spyOn(EventBus, '$emit')
    Vue.$httpClient.defaults.adapter = async config => {
      const response = { data: { error: { message: 'muon-link policy refused this request: not on the remote allowlist' } }, status: 403, statusText: '', headers: {}, config }
      throw new AxiosError('refused', 'ERR_BAD_REQUEST', config, {}, response)
    }
    await expect(Vue.$httpClient.get('/server/muon/access/get')).rejects.toBeInstanceOf(AxiosError)
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('over WebTransport, said plainly', () => {
  beforeEach(() => { Vue.$httpClient.defaults.baseURL = WT_API_URL })

  it('a key that is not there reads as absent, not as a failure', async () => {
    emit.mockImplementationOnce((async (_method: string, options: { onError: (e: object) => void }) => {
      options.onError({ code: 404, message: "Database key 'a.b' in namespace 'fluidd' not found" })
      return undefined
    }) as never)
    const error = await httpClientActions.serverDatabaseItemGet('fluidd', { params: { key: 'a.b' } }).catch(e => e)
    expect(missingDatabaseKey(error)).toBe(true)
  })

  it('a refused download is said in one line', async () => {
    const toast = vi.spyOn(EventBus, '$emit')
    Vue.$httpClient.defaults.adapter = async config => {
      const response = { data: new Blob(), status: 403, statusText: '', headers: {}, config }
      throw new AxiosError('refused', 'ERR_BAD_REQUEST', config, {}, response)
    }
    await expect(Vue.$httpClient.get('/server/files/gcodes/a.gcode', { onDownloadProgress: () => {} })).rejects.toBeInstanceOf(AxiosError)
    expect(toast.mock.calls.map(c => c[0])).toEqual(["This printer didn't allow that download over this connection."])
  })
})

describe('on a plain address', () => {
  it('nothing changes', async () => {
    Vue.$httpClient.defaults.baseURL = 'http://printer.local'
    await httpClientActions.serverDatabaseItemPost('fluidd', 'k', 2)
    expect(sent).toEqual(['post /server/database/item'])
    expect(permissionsPath(false)).toBe('/server/aux/permissions')
  })
})

it('a key nothing has written is not a toast', async () => {
  const toast = vi.spyOn(EventBus, '$emit')
  await (socketStore.onSocketError as (c: object, p: object) => Promise<void>)({ commit: vi.fn(), dispatch: vi.fn(), rootState: {} },
    { code: 404, message: 'Key not found', __request__: { method: 'server.database.get_item' } })
  expect(toast).not.toHaveBeenCalled()
})

describe('permission settings the caller may not change', () => {
  const body = { claimed: false, knobs: [] }
  it('are marked from can_change, and a printer without it is as before', () => {
    expect(parsePermissions(body)?.canChange).toBeUndefined()
    expect(parsePermissions({ ...body, can_change: false, change_refusal: 'paired_only' })).toMatchObject({ canChange: false, changeRefusal: 'paired_only' })
    expect(changeRefusalLine('paired_only')).toContain('paired device')
    expect(changeRefusalLine('owner_only')).toBe("Only the printer's owner can change these.")
  })
})
