import _Vue from 'vue'
import { trackActions } from '@/services/http-actions'
import { noteHttpRequest } from '@/services/print-start/interrupt'
import { EventBus } from '@/eventBus'
import { consola } from 'consola'
import { noteNormalAnswer, notYetReason, notePrinterNotYet, setupPrinterId } from '@/services/muon-setup/waiting'
import { isBackgroundRequest, notYetMessage, setupAddressMessage } from '@/services/muon-setup/refused'
import axios, { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { Globals } from '@/globals'
import type { Store } from 'vuex'
import type { RootState } from '@/store/types'
import { isTransportApiUrl } from '@/services/muon-cloud/origin'
import { policyRefusedText } from '@/services/managed-transport/refusal'
import { isNetworkError, noteNetworkAnswer, noteNetworkError } from '@/services/connection/network'
import { beingOpened } from '@/services/connection/being-opened'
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

  // The same transport URL can have another printer behind it by the time the answer comes.
  const requested = new WeakMap<InternalAxiosRequestConfig, string>()
  const current = (config: InternalAxiosRequestConfig) => !requested.has(config) ||
    requested.get(config) === setupPrinterId(config.baseURL ?? store.state.config.apiUrl)

  const requestInterceptor = async (config: InternalAxiosRequestConfig) => {
    const url = config.baseURL ?? store.state.config.apiUrl
    if (isTransportApiUrl(url)) requested.set(config, setupPrinterId(url))
    // A cancel or pause over HTTP ends a start still being checked.
    noteHttpRequest(config.url ?? '')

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
        if (current(response.config)) noteNormalAnswer(response.config.baseURL ?? store.state.config.apiUrl, response.config.url ?? '')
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

    message = setupAddressMessage(message) ?? message

    // A printer that is new takes only its set-up. Noted; a background read is silent, a press says why.
    const reason = notYetReason(error.response.data)
    if (reason) {
      consola.debug('Not before its set-up', error.config?.url, reason)
      if (!error.config || current(error.config)) notePrinterNotYet(error.config?.baseURL ?? store.state.config.apiUrl, reason)
      if (error.config?.onDownloadProgress || !isBackgroundRequest(error.config?.method, error.config?.url || '')) {
        EventBus.$emit(notYetMessage(reason, store.getters?.['config/getDisplayName'] || 'The printer'), { type: 'error' })
      }
      return Promise.reject(error)
    }

    const url = error.config?.url || ''
    // The USB routes answer in the page itself (a stick that is gone, no space...).
    const quiet = quietErrorRequests.includes(url) || url.startsWith('/server/muon/usb/')

    // A download the person asked for is not a background read: refused, it is said (its body may not be readable).
    if (error.response.status === 403 && isTransportApiUrl(store.state.config.apiUrl) && url.startsWith('/server/files/') && error.config?.onDownloadProgress) {
      EventBus.$emit("This printer didn't allow that download over this connection.", { type: 'error' })
      return Promise.reject(error)
    }

    // A cloud printer's gateway refuses what a remote session may never
    // reach (Moonraker's users, the Aux API, updates). A read refused that
    // way is expected, and the page shows the feature as unavailable; a
    // toast on each one only said "Server error" (14 Oct 2026).
    if (
      error.response.status === 403 &&
      isTransportApiUrl(store.state.config.apiUrl) &&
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
        if (error.config?.withAuth) {
          const firstToken = url === '/access/oneshot_token' && beingOpened.token === 'pending' &&
            current(error.config) && (error.config.baseURL ?? store.state.config.apiUrl) === store.state.config.apiUrl
          store.dispatch('auth/logout')
          // Logout closes the socket and clears its pending attempt.
          if (firstToken) beingOpened.token = 'refused'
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
