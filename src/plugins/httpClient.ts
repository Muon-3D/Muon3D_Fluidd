import _Vue from 'vue'
import { trackActions } from '@/services/http-actions'
import { EventBus } from '@/eventBus'
import { consola } from 'consola'
import axios, { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { Globals } from '@/globals'
import type { Store } from 'vuex'
import type { RootState } from '@/store/types'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { forgetPrinterSession, heldSessionFor, isGateErrorCode, SESSION_HEADER } from '@/services/muon-cloud/printer-session'
import { policyRefusedText } from '@/services/managed-transport/refusal'
import { isNetworkError, noteNetworkAnswer, noteNetworkError } from '@/services/connection/network'
import { guardPlainRequest, PlainAddressRefused } from '@/services/printer-credentials'

const createHttpClient = (store: Store<RootState>) => {
  // Create a base instance with sane defaults.
  const httpClient = axios.create({
    withAuth: true,
    timeout: Globals.NETWORK_REQUEST_TIMEOUT
  })

  httpClient.defaults.headers.common['Content-Type'] = 'application/json'
  trackActions(httpClient)

  // For these paths, we force remove the withAuth flag.
  const unauthenticatedPaths = [
    '/access/login',
    '/access/refresh_token'
  ]

  // For these paths, we don't emit an error because we handle them
  // downstream.
  const handledErrorRequests = {
    400: [
      '/access/login'
    ],
    // Behind the muon-link Bluetooth bridge the printer refuses these for
    // every role. The socket opens without a one-shot token, and the page
    // keeps the printer's address when it can't learn its name (KAN-435).
    403: [
      '/access/oneshot_token',
      '/server/muon/identity'
    ],
    502: [
      '/access/oneshot_token',
      '/access/user'
    ]
  }

  // For these paths, no status is toasted: the page that asked shows the
  // printer's answer itself (a developer-mode refusal names who may ask).
  const quietErrorRequests = [
    '/server/muon/dev_mode/request',
    '/server/muon/identity/name',
    '/server/muon/timezone',
    '/access/settings'
  ]

  const requestInterceptor = async (config: InternalAxiosRequestConfig) => {
    // Check our auth token.
    // If the token is about to expire...
    // Attempt to refresh the token.
    // This would only run if we have tokens defined. Otherwise it's
    // assumed we're trusted by moonraker.
    // Don't check for the refresh token path
    // An emergency stop doesn't wait for that either (KAN-12607).
    if (config.url !== '/access/refresh_jwt' && !config.urgent) {
      const isExpiring = await store.dispatch('auth/checkToken')
      if (isExpiring) {
        const token = await store.dispatch('auth/refreshTokens')
        if (token) config.headers.Authorization = `Bearer ${token}`
      }
    }

    // A printer session already obtained for this printer rides on its calls (KAN-9775); none held, nothing added.
    // Only when the request really goes to the printer the session belongs to.
    let target = ''
    try { target = httpClient.getUri(config) } catch { /* no address: no session */ }
    const session = /^https?:/i.test(target) ? heldSessionFor(target) : null
    if (session) config.headers.set(SESSION_HEADER, session)

    // If this is a request for an api path known to not be authenticated, then
    // remove the withAuth flag.
    const path = config.url || ''
    if (unauthenticatedPaths.includes(path)) config.withAuth = false

    // Last, so nothing above can put a sign-in back (KAN-12442).
    guardPlainRequest(config)
    return config
  }

  const responseInterceptor = (response: AxiosResponse) => {
    noteNetworkAnswer()
    switch (response.status) {
      case 200:
      // We can reasonably assume that successfull moonraker responses
      // determine a user is trusted or authenticated in some way.
        if (
          store.state.config.apiUrl &&
          response.config.baseURL === store.state.config.apiUrl &&
          response.config.withAuth
        ) {
        // Set authenticated to true.
          store.commit('auth/setAuthenticated', true)
        }
        break
      default:
    }
    return response
  }

  const errorInterceptor = (error: AxiosError<string | { error?: string | { message?: string} } | undefined>) => {
    let message: string | undefined

    // It never left (KAN-12442): the person asked for something only a secret can do. Reads are asked by the page itself.
    if (error instanceof PlainAddressRefused) {
      EventBus.$emit((error as PlainAddressRefused).message, { type: 'error' })
      return Promise.reject(error)
    }

    // Check if its a network / server error.
    if (!error.response || error.code === 'ERR_NETWORK') {
    // Network / Server Error.
      if (isNetworkError(error)) noteNetworkError()
      if (error.message) message = error.message
      consola.debug(message || 'Network error')
      return Promise.reject(error)
    }

    // Any answer, even a refusal, means the network is there.
    noteNetworkAnswer()

    // All other errors. muon-link answers a refusal as {"error": "<why>"}.
    if (typeof error.response.data === 'object') {
      const answer = error.response.data.error
      message = typeof answer === 'string' ? answer : answer?.message
    } else {
      message = error.response.data
    }

    const url = error.config?.url || ''
    // The USB routes answer in the page itself (a stick that is gone, no space...).
    const quiet = quietErrorRequests.includes(url) || url.startsWith('/server/muon/usb/')

    // A cloud printer's gateway refuses what a remote session may never
    // reach (Moonraker's users, the Aux API, updates). A read refused that
    // way is expected, and the page shows the feature as unavailable; a
    // toast on each one only said "Server error" (14 Oct 2026).
    if (
      error.response.status === 403 &&
      isManagedApiUrl(store.state.config.apiUrl) &&
      (error.config?.method ?? 'get').toLowerCase() === 'get' &&
      (/muon-link policy refused/.test(message ?? '') || policyRefusedText(message))
    ) {
      consola.debug('Refused through Muon3D', url, message)
      return Promise.reject(error)
    }
    switch (error.response.status) {
      case 500:
        consola.debug(error.response.status, error.message, message)
        if (!quiet) EventBus.$emit(message || 'Server error', { type: 'error' })
        break
      case 502:
      case 403:
      case 400:
        consola.debug(error.response.status, error.message, message)
        if (!quiet && !handledErrorRequests[error.response.status].includes(url)) {
          EventBus.$emit(message || 'Server error', { type: 'error' })
        }
        break
      case 401:
        // The printer's gate refusing a session is not Moonraker refusing the user's sign-in (KAN-9775).
        // A session the printer no longer knows is forgotten, so it is not sent again; the next call takes a fresh one.
        if ((error.response.data as { error?: unknown } | undefined)?.error === 'session_invalid') {
          try { forgetPrinterSession(httpClient.getUri(error.config)) } catch { /* no address: nothing to forget */ }
        }
        if (error.config?.withAuth && !isGateErrorCode((error.response.data as { error?: unknown } | undefined)?.error)) {
        // logout.
          store.dispatch('auth/logout')
        }
        break
      case 404:
        consola.debug(error.response.status, error.message, message)
        // EventBus.$emit(message || 'Server error', { type: 'warning' })
        break
      default:
        consola.debug(error.response.status, error.message)
        if (!quiet) EventBus.$emit(message || 'Server error', { type: 'error' })
    }

    return Promise.reject(error)
  }

  httpClient.interceptors.request.use(requestInterceptor, errorInterceptor)
  httpClient.interceptors.response.use(responseInterceptor, errorInterceptor)

  return httpClient
}

// Extend axios config to include anything we may need.
declare module 'axios' {
  export interface AxiosRequestConfig {
    // Enables axios to redirect if we encounter a 401, and sets the
    // authenticated flag dependant on our responses.
    withAuth?: boolean;
    // Sent at once, with the sign-in we have: no token check or refresh first.
    urgent?: boolean;
  }
}

export const HttpClientPlugin = {
  install (Vue: typeof _Vue, options?: HttpClientPluginOptions) {
    if (!options?.store) {
      throw new Error('store is required')
    }

    const httpClient = createHttpClient(options.store)
    Vue.prototype.$httpClient = httpClient
    Vue.$httpClient = httpClient
  }
}

interface HttpClientPluginOptions {
  store?: Store<RootState>
}

declare module 'vue/types/vue' {
  interface Vue {
    $httpClient: ReturnType<typeof createHttpClient>;
  }

  interface VueConstructor {
    $httpClient: ReturnType<typeof createHttpClient>;
  }
}
