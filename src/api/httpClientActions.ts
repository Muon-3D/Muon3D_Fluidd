import Vue from 'vue'
import type { AxiosRequestConfig, AxiosResponse } from 'axios'
import { uploadChecksum } from '@/utils/uploadChecksum'
import { isWebTransportApiUrl } from '@/services/muon-cloud/origin'

/** A printer open over WebTransport (KAN-9628). */
const overSession = () => isWebTransportApiUrl(Vue.$httpClient?.defaults?.baseURL)

/**
 * KAN-12816: over WebTransport the gate refuses a database write, and a read of one key, over HTTP. It takes both on
 * the socket. Answered in the HTTP shape, so no caller can tell.
 */
async function socketDatabase<T> (method: string, params: Record<string, unknown>) {
  let refused: { code?: number, message?: string } | undefined
  const result = await Vue.$socket?.emit(method, { params, onError: error => { refused = error } })
  if (result === undefined) {
    const failure = new Error(refused?.message ?? `${method} did not succeed`)
    // As the HTTP client would throw it: a caller reads an absent key from the status and the printer's words.
    throw refused ? Object.assign(failure, { response: { status: refused.code, data: { error: refused } } }) : failure
  }
  return { data: { result: result as { namespace: string, key: string, value: T } } } as AxiosResponse<{ result: { namespace: string, key: string, value: T } }>
}

export const httpClientActions = {
  get<T = unknown, R = AxiosResponse<T>, D = unknown> (url: string, options?: AxiosRequestConfig) {
    return Vue.$httpClient.get<T, R, D>(url, options)
  },

  post<T = unknown, R = AxiosResponse<T>, D = unknown> (url: string, data: D, options?: AxiosRequestConfig) {
    return Vue.$httpClient.post<T, R, D>(url, data, options)
  },

  postForm<T = unknown, R = AxiosResponse<T>, D = unknown> (url: string, data: D, options?: AxiosRequestConfig) {
    return Vue.$httpClient.postForm<T, R, D>(url, data, options)
  },

  delete<T = unknown, R = AxiosResponse<T>, D = unknown> (url: string, options?: AxiosRequestConfig) {
    return Vue.$httpClient.delete<T, R, D>(url, options)
  },

  get defaults () {
    return Vue.$httpClient.defaults
  },

  accessInfoGet (options?: AxiosRequestConfig) {
    return this.get<{
      result: {
        default_source: string,
        available_sources: string[]
      }
    }>('/access/info', options)
  },

  accessRefreshJwtPost (refresh_token: string, options?: AxiosRequestConfig) {
    return this.post<{
      result: {
        username: string,
        token: string,
        action: string,
        source: string
      }
    }>('/access/refresh_jwt', { refresh_token }, options)
  },

  accessLoginPost (username: string, password: string, source = 'moonraker', options?: AxiosRequestConfig) {
    return this.post<{
      result: {
        username: string,
        token: string,
        refresh_token: string,
        action: string,
        source: string
      }
    }>('/access/login', {
      username,
      password,
      source
    }, options)
  },

  accessLogoutPost (options?: AxiosRequestConfig) {
    return this.post<{
      result: {
        username: string,
        action: string
      }
    }>('access/logout', undefined, options)
  },

  accessOneshotTokenGet (options?: AxiosRequestConfig) {
    return this.get<{
      result: string
    }>('/access/oneshot_token', options)
  },

  accessCurrentUserGet (options?: AxiosRequestConfig) {
    return this.get<{
      result: {
        username: string,
        source: string,
        created_on: number
      }
    }>('/access/user', options)
  },

  accessUsersListGet (options?: AxiosRequestConfig) {
    return this.get<{
      result: {
        users: Array<{
          username: string,
          source: string,
          created_on: number
        }>
      }
    }>('/access/users/list', options)
  },

  accessUserPost (username: string, password: string, options?: AxiosRequestConfig) {
    return this.post<{
      result: {
        username: string,
        token: string,
        refresh_token: string,
        action: string,
        source: string
      }
    }>('/access/user', {
      username,
      password
    }, options)
  },

  accessUserDelete (username: string, options?: AxiosRequestConfig) {
    return this.delete<{
      result: {
        username: string,
        action: string
      }
    }>('/access/user', {
      ...options,
      params: { username }
    })
  },

  accessUserPasswordPost (password: string, new_password: string, options?: AxiosRequestConfig) {
    return this.post<{
      result: {
        username: string,
        action: string
      }
    }>('/access/user/password', {
      password,
      new_password
    }, options)
  },

  accessApiKeyGet (options?: AxiosRequestConfig) {
    return this.get<{
      result: string
    }>('/access/api_key', options)
  },

  accessApiKeyPost (options?: AxiosRequestConfig) {
    return this.post<{
      result: string
    }>('/access/api_key', undefined, options)
  },

  serverDatabaseItemGet<T = unknown> (namespace: string, options?: AxiosRequestConfig) {
    const key = options?.params?.key
    if (key && overSession()) return socketDatabase<T>('server.database.get_item', { namespace, key })
    return this.get<{
      result: {
        namespace: string,
        key: string,
        value: T
      }
    }>(`/server/database/item?namespace=${namespace}`, options)
  },

  serverDatabaseItemPost<T = unknown> (namespace: string, key: string, value: T, options?: AxiosRequestConfig) {
    if (overSession()) return socketDatabase<T>('server.database.post_item', { namespace, key, value })
    return this.post<{
      result: {
        namespace: string,
        key: string,
        value: T
      }
    }>('/server/database/item', {
      namespace,
      key,
      value
    }, options)
  },

  serverDatabaseItemDelete<T = unknown> (namespace: string, key: string, options?: AxiosRequestConfig) {
    if (overSession()) return socketDatabase<T>('server.database.delete_item', { namespace, key })
    return this.delete<{
      result: {
        namespace: string,
        key: string,
        value: T
      }
    }>(`/server/database/item?namespace=${namespace}&key=${key}`, options)
  },

  async serverFilesUploadPost (file: File, path: string, root: string, print?: boolean, options?: AxiosRequestConfig) {
    const formData = new FormData()

    formData.append('checksum', await uploadChecksum(file))
    formData.append('file', file, file.name)
    formData.append('path', path)
    formData.append('root', root)
    if (print) {
      formData.append('print', 'true')
    }

    return this.postForm<{
      result: {
        item: {
          path: string,
          root: string
        }
        print_started?: boolean,
        action: string
      }
    }>('/server/files/upload', formData, options)
  },

  serverFilesGet<T = unknown> (filepath: string, options?: AxiosRequestConfig) {
    return this.get<T>(`/server/files/${encodeURI(filepath)}?date=${Date.now()}`, options)
  },

  // Developer-mode state for a client that is not allowed to change it.
  //
  // DEV-4 wants the mode shown in the interface as well as on the panel, and
  // SEC-2 keeps /server/aux/dev_mode on the floor -- a deny that covers reading
  // the state, not only setting it. /server/muon/dev_mode is the read-only
  // endpoint the Moonraker fork publishes off that floor for exactly this
  // purpose: GET only, no request body forwarded, and no path from it to a
  // write. MuonUI reads the same endpoint.
  serverMuonDevModeGet (options?: AxiosRequestConfig) {
    return this.get<{
      result: {
        enabled: boolean
      }
    }>('/server/muon/dev_mode', options)
  },

  // The printer's name and serial suffix (and, where it reports one, its
  // serial), as Muon's Moonraker publishes them.
  serverMuonIdentityGet (options?: AxiosRequestConfig) {
    return this.get<Record<string, unknown>>('/server/muon/identity', options)
  },

  // The owner's rename of the printer itself (not just this Control's label).
  // An empty name brings back the name on the label. The printer decides who
  // may: LAN and hotspot while it is Open, the owner over the relay.
  // The printer's time zone, after set-up. An older image has no such route
  // and answers 404; the page then hides the row.
  serverMuonTimezoneGet (options?: AxiosRequestConfig) {
    return this.get<Record<string, unknown>>('/server/muon/timezone', options)
  },

  serverMuonTimezonePost (zone: string, options?: AxiosRequestConfig) {
    return this.post<Record<string, unknown>>('/server/muon/timezone', { zone }, options)
  },

  serverMuonIdentityNamePost (name: string, options?: AxiosRequestConfig) {
    return this.post<Record<string, unknown>>('/server/muon/identity/name', { name }, options)
  }
}
