import Vue from 'vue'
import { normalInstance } from './services/muon-cloud/ids'
import { permissionRefused } from '@/services/managed-transport/refusal'
import { localSession } from '@/services/muon-cloud/local-session'
import store from './store'
import { consola } from 'consola'
import { Globals } from './globals'
import type { ApiConfig, InitConfig, HostConfig, InstanceConfig } from './store/config/types'
import axios from 'axios'
import router from './router'
import { routeAfterInit } from './router/afterInit'
import { httpClientActions } from './api/httpClientActions'
import sanitizeEndpoint from './util/sanitize-endpoint'
import webSocketWrapper from './util/web-socket-wrapper'
import promiseAny from './util/promise-any'
import sleep from './util/sleep'
import { setAuxApiBasePath } from './aux_api/useAuxApi'
import { resetSetupState } from './services/muon-setup/state'
import { resetGates } from './services/gates/state'
import { isManagedApiUrl, isTransportApiUrl } from './services/muon-cloud/origin'
import { activeSlug, correctAddress, isActiveSlug, learnActiveIdentity } from './services/printer-pages'
import { configureModelsTransport } from './services/library/transport'
import { ownEndpoint } from './util/own-endpoint'
import { refusalIsIts, verifyLocalIdentity } from './services/muon-cloud/identity-check'
import { printerName } from './services/secure-origin'
import { HEAD_START_MS } from './services/muon-cloud/secure-head-start'
import { deferred } from './services/muon-cloud/deferred-open'
import { rememberByAddress } from './services/muon-cloud/direct-address-state'

export { ownEndpoint }

// Load API configuration
/**
 * 1. Load API config.
 *    - Load from local storage, if it exists, if not;
 *    - Ping common endpoints, alongside browser url;
 * 2. Commit instance / api config to store.
 * 3. Load the active instance UI config, if it exists and commit to store.
 * 4. Resume Vue Init
 */

/**
 * The answer to the config.json request index.html starts while the page is
 * still being parsed. Taken once; null when there was none or it failed, and
 * the caller then asks for itself.
 */
export const takePreloadedHostConfig = async (): Promise<HostConfig | null> => {
  const pending = window.__muonHostConfig
  window.__muonHostConfig = undefined
  if (!pending) return null
  const config = await pending.catch(() => null)
  return config && typeof config === 'object' && !Array.isArray(config) ? config : null
}

const getHostConfig = async () => {
  const preloaded = await takePreloadedHostConfig()
  if (preloaded) {
    consola.debug('Loaded web host configuration', preloaded)
    return preloaded
  }
  const hostConfigResponse = await httpClientActions.get<HostConfig>(`${import.meta.env.BASE_URL}config.json`)
  if (hostConfigResponse && hostConfigResponse.data) {
    consola.debug('Loaded web host configuration', hostConfigResponse.data)
    return hostConfigResponse.data
  } else {
    consola.debug('Failed loading web host configuration')
    throw new Error('Unable to load host configuration. Please check the host.')
  }
}

/** How long a start-up request may take before Fluidd stops waiting for it. */
const STARTUP_REQUEST_TIMEOUT_MS = 8000

/** How long the printer last used may take to answer before the page's own is used. */
const SAVED_PRINTER_ANSWER_MS = 3000

/** Whether anything answers HTTP at `apiUrl` within `timeout`. Any status counts. */
export const answersWithin = async (apiUrl: string, timeout: number): Promise<boolean> => {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)
  try {
    await fetch(`${apiUrl.replace(/\/+$/, '')}/server/info`, { mode: 'no-cors', cache: 'no-store', signal: controller.signal })
    return true
  } catch {
    return false
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * The page says another printer answers at the saved address, in the words Control already uses for it (KAN-9809). It is
 * loaded on its own so the start does not wait for it, and so this file does not import the open itself.
 */
export const saySomeoneElseAnswers = (label: string, wanted: string, address: string, foundId: string, foundName: string | null): void => {
  import('./services/muon-cloud/activate')
    .then(m => m.noteDifferentPrinter(label, wanted, new URL(address).hostname, foundId, foundName))
    .catch(() => {})
}

/**
 * The printer to start on, given the one used last. A printer's own page
 * whose last printer is somewhere else, such as an address from another
 * network, used to wait for the operating system's connection timeout
 * (21 s on Windows, about 2 minutes on Linux and Android) on a black screen,
 * then show "No moonraker connection" for the wrong address. When the last
 * printer does not answer quickly and the page's own does, start on the
 * page's own; the other stays saved.
 */
export const startingPrinter = async (
  active: InstanceConfig,
  own: string | null,
  answers: (apiUrl: string, timeout: number) => Promise<boolean> = answersWithin,
  identify: typeof verifyLocalIdentity = verifyLocalIdentity,
  say: typeof saySomeoneElseAnswers = saySomeoneElseAnswers
): Promise<InstanceConfig | ApiConfig> => {
  if (!own || isTransportApiUrl(active.apiUrl)) return active
  const ownApi = Vue.$filters.getApiUrls(own)
  if (ownApi.apiUrl.replace(/\/+$/, '') === active.apiUrl.replace(/\/+$/, '')) {
    // KAN-9815: the saved address is the page's own, yet another printer may hold it by now. One short read of who
    // answers, with the same 3 s limit as below; no answer, or an entry with no id, starts as it always did.
    if (!active.endpointId) return active
    const who = await identify(active.apiUrl, [active.endpointId], SAVED_PRINTER_ANSWER_MS)
    if (who.verdict !== 'mismatch') return active
    // Start on the printer that really answers, never under the saved name. It is not saved by this start.
    const found: InstanceConfig = {
      ...ownApi,
      name: who.foundName ?? '',
      active: true,
      temporary: true,
      endpointId: who.foundId
    }
    localSession.instance = { ...found }
    say(active.name || 'the printer', active.endpointId, ownApi.apiUrl, who.foundId, who.foundName)
    return found
  }
  const [lastAnswers, ownAnswers] = await Promise.all([
    answers(active.apiUrl, SAVED_PRINTER_ANSWER_MS),
    answers(ownApi.apiUrl, SAVED_PRINTER_ANSWER_MS)
  ])
  if (!ownAnswers) return active
  if (lastAnswers) {
    // Any device can have the address by now, and its 401 or 403 would read as this printer's (KAN-12442).
    const { verdict } = await identify(active.apiUrl, [active.endpointId], SAVED_PRINTER_ANSWER_MS)
    if (verdict !== 'mismatch' && verdict !== 'refused') return active
  }
  consola.debug('The printer used last did not answer; starting on this page\'s own', active.apiUrl, ownApi)
  return ownApi
}

/**
 * KAN-7615: a hosted page (control.muon3d.com) is not a printer, yet a saved
 * entry whose address is that page's own origin could still be restored: it
 * opened a "control.muon3d.com" row stuck on Connecting. Such entries are
 * dropped from the saved list on a page that may not be a printer.
 */
export const withoutOwnOrigin = (
  instances: InstanceConfig[],
  own: string | null,
  loc: { origin: string } = document.location
): InstanceConfig[] => {
  if (own) return instances
  const origin = loc.origin.toLowerCase()
  return instances.filter(instance => {
    try {
      return new URL(instance.apiUrl).origin.toLowerCase() !== origin
    } catch {
      return true
    }
  })
}

/** Whether `apiUrl` is a printer's secure name, asked from another https page. */
function isSecureName (apiUrl: string): boolean {
  if (document.location.protocol !== 'https:') return false
  try {
    const host = new URL(apiUrl).hostname
    return !!printerName(host) && host !== document.location.hostname
  } catch {
    return false
  }
}

/**
 * KAN-12763: a saved secure name the network hides used to be started on, so no other way to the printer was ever tried.
 * One that answers within its head start is started on as before. One that does not is left to its page, which tries the
 * name, then Muon3D, then the plain address, as every other open does.
 */
export const hiddenName = async (
  active: InstanceConfig,
  own: string | null,
  answers: (apiUrl: string, timeout: number) => Promise<boolean> = answersWithin
): Promise<boolean> => {
  if (own || !active.endpointId || !isSecureName(active.apiUrl)) return false
  return !(await answers(active.apiUrl, HEAD_START_MS))
}

export const getApiConfig = async (hostConfig: HostConfig): Promise<ApiConfig | InstanceConfig> => {
  // Local storage load
  if (Globals.LOCAL_INSTANCES_STORAGE_KEY in localStorage) {
    const stored = JSON.parse(localStorage[Globals.LOCAL_INSTANCES_STORAGE_KEY]) as InstanceConfig[]
    const saved = Array.isArray(stored) ? stored.map(normalInstance) : stored
    const instances = Array.isArray(saved) ? withoutOwnOrigin(saved, ownEndpoint(hostConfig)) : saved
    if (Array.isArray(saved) && instances.length !== saved.length) {
      localStorage.setItem(Globals.LOCAL_INSTANCES_STORAGE_KEY, JSON.stringify(instances))
    }
    if (instances && instances.length) {
      for (const config of instances) {
        // I-133: a saved plain-http printer is never started on from the https site. Its page opens it (printer-pages),
        // by the best way there is now: its secure name and Muon3D are asked first, on every reload (KAN-12442).
        if (config.active && !(document.location.protocol === 'https:' && /^http:/i.test(config.apiUrl))) {
          consola.debug('API Config from Local Storage', config)
          if (await hiddenName(config, ownEndpoint(hostConfig))) {
            deferred.printer = config
            return { apiUrl: '', socketUrl: '' } satisfies ApiConfig
          }
          return startingPrinter(config, ownEndpoint(hostConfig))
        }
      }
    }
  }

  // If local storage not set, then ping the browser url.
  const endpoints: string[] = []
  const blacklist: string[] = []

  if (hostConfig && 'blacklist' in hostConfig && hostConfig.blacklist.length) {
    blacklist.push(...hostConfig.blacklist)
  }

  // If endpoints are defined in the hostConfig file,
  // we want to load these on initial application launch
  if (hostConfig && 'endpoints' in hostConfig && hostConfig.endpoints.length) {
    endpoints.push(
      ...hostConfig.endpoints
        .map(sanitizeEndpoint)
        .filter((endpoint): endpoint is string => !!endpoint))
  }

  // Add the browsers url to our endpoints list, unless black listed. The
  // match is on the whole host: a fragment such as "muon3d" or "app" is not a
  // blacklisted host, and a printer so named must still probe itself.
  const hostname = document.location.hostname.toLowerCase()
  if (!blacklist.some(s => s.toLowerCase() === hostname)) {
    // Add the browser url.
    endpoints.push(`${document.location.protocol}//${document.location.host}`)

    // Add the moonraker endpoints...
    const port = document.location.protocol === 'https:' ? '7130' : '7125'

    endpoints.push(`${document.location.protocol}//${document.location.hostname}:${port}`)
  }

  // Nothing left to probe, as on a blacklisted host such as control.muon3d.com:
  // no printer can answer, so don't hold the first paint for the timeout.
  if (endpoints.length === 0) {
    return {
      apiUrl: '',
      socketUrl: ''
    } satisfies ApiConfig
  }

  const abortController = new AbortController()

  try {
    const { signal } = abortController

    const defaultOnTimeout = async () => {
      await sleep(5000, signal)

      return {
        apiUrl: '',
        socketUrl: ''
      } satisfies ApiConfig
    }

    return await promiseAny([
      ...endpoints.map(async (endpoint) => {
        const apiEndpoints = Vue.$filters.getApiUrls(endpoint)

        await webSocketWrapper(apiEndpoints.socketUrl, signal)

        return apiEndpoints
      }),
      defaultOnTimeout()
    ])
  } finally {
    abortController.abort()
  }
}

const getMoorakerDatabase = async (apiConfig: ApiConfig, namespace: string) => {
  const result = {
    data: {} as any,
    refused: false,
    apiConnected: true,
    apiAuthenticated: true
  }

  if (apiConfig.apiUrl !== '' && apiConfig.socketUrl !== '') {
    try {
      // A printer on the network gets a time limit. One that is not there
      // used to hold the first paint for the operating system's own timeout.
      // A cloud printer's requests travel over Iroh, which has its own.
      const options = isManagedApiUrl(apiConfig.apiUrl) ? {} : { timeout: STARTUP_REQUEST_TIMEOUT_MS }
      const response = await httpClientActions.serverDatabaseItemGet(namespace, options)

      result.data = response.data.result.value

      consola.debug('loaded db', namespace, result.data)
    } catch (e) {
      switch (axios.isAxiosError(e) ? e.response?.status : 0) {
        case 404:
          // Connected but database does not yet exist
          break

        case 401:
          // The API is technically connected, but we're un-authenticated.
          // Not through Muon3D: the console's grant is the sign-in there, and
          // Moonraker's own login is refused to every remote session.
          if (!isManagedApiUrl(apiConfig.apiUrl)) result.apiAuthenticated = false
          break

        default:
          result.refused = permissionRefused(e)
          consola.debug('API Down / Not Available:', e)
          result.apiConnected = false
          break
      }
    }
  } else {
    result.apiConnected = false
    result.apiAuthenticated = false
  }

  return result
}

export interface AppInitOptions {
  /**
   * Whether the printer being loaded is still the one wanted. A switch that
   * another replaced still finishes loading, but must not move the address
   * or learn an identity for the printer Fluidd is on by then.
   */
  isCurrent?: () => boolean
}

export const appInit = async (apiConfig?: ApiConfig, hostConfig?: HostConfig, options: AppInitOptions = {}): Promise<InitConfig> => {
  const isCurrent = options.isCurrent ?? (() => true)

  // Reset the store to its default state.
  await store.dispatch('reset', undefined, { root: true })

  // A reset leaves the API "connected" and the user signed out, which every
  // view reads as "the printer answered and wants its login". Until the
  // printer says so with a 401, Fluidd doesn't ask: over the cloud the first
  // answer takes seconds, and the login page came up for a printer that has
  // none, then posted the password to an address muon-link always refuses
  // (14 Oct 2026). A 401 below, or later from any request, signs out again.
  store.commit('auth/setAuthenticated', true)
  // The setup state lives outside Vuex; drop the previous printer's too, or a
  // higher rev from it would win over the new printer's notifications.
  resetSetupState()
  // And the gates', so one printer's answer never reads as the next one's.
  resetGates()

  // Load the Host Config
  if (!hostConfig) {
    hostConfig = await getHostConfig()
  }

  configureModelsTransport(hostConfig)

  if (!(Globals.LOCAL_INSTANCES_STORAGE_KEY in localStorage)) {
    for (const endpoint of hostConfig.endpoints) {
      apiConfig = Vue.$filters.getApiUrls(endpoint)
      await store.dispatch('config/initLocal', { apiConfig })
    }
  }

  // Load the API Config
  if (!apiConfig) {
    apiConfig = await getApiConfig(hostConfig)
  }

  // KAN-12763: something real is being loaded, so the printer the page could not start on is no longer the one in hand.
  if (apiConfig.apiUrl) deferred.printer = null

  // Setup axios
  if (apiConfig.apiUrl) httpClientActions.defaults.baseURL = apiConfig.apiUrl

  if (apiConfig.apiUrl) setAuxApiBasePath(apiConfig.apiUrl)

  // Just sets the api urls
  await store.dispatch('config/onInitApiConfig', apiConfig)
  consola.debug('inited apis', store.state.config, apiConfig)

  // Init authentication
  await store.dispatch('auth/initAuth')

  // Load any configuration we may have in moonrakers db
  let refused = false
  let apiConnected = true
  let apiAuthenticated = true
  for (const { NAMESPACE, ROOTS } of Object.values(Globals.MOONRAKER_DB)) {
    if (!apiConnected && !apiAuthenticated) {
      break
    }

    if (Object.keys(ROOTS).length === 0) {
      continue
    }

    const result = await getMoorakerDatabase(apiConfig, NAMESPACE)

    refused = result.refused
    apiAuthenticated = result.apiAuthenticated
    apiConnected = result.apiConnected

    if (!apiConnected || !apiAuthenticated) {
      break
    }

    const { data } = result

    const roots = Object.values<Record<string, any>>(ROOTS)

    const promises = roots.map(async (root) => {
      const value = root.name ? data[root.name] : data

      if (root.migrate_only) {
        if (value) store.dispatch(root.dispatch, value)
      } else {
        if (!value) {
          try {
            await httpClientActions.serverDatabaseItemPost(NAMESPACE, root.name, {})
          } catch (e) {
            consola.debug('Error creating database item', e)
          }
        }

        await store.dispatch(root.dispatch, value || {})
      }
    })

    await Promise.all(promises)
  }

  // The printer answered, and wants its login.
  if (apiConnected && !apiAuthenticated) store.commit('auth/setAuthenticated', false)

  // apiConfig could have empty strings, meaning we have no valid connection.
  await store.dispatch('init', { apiConfig, hostConfig, apiConnected })

  // Replaced by a later switch while it loaded: that one owns the address. Its result is not read.
  if (!isCurrent()) return { apiConfig, hostConfig, apiConnected, apiAuthenticated, localRefusal: false }

  // Only the printer's own word counts: another device at its old address says nothing of anyone's access (KAN-12442).
  const localRefusal = refused && !isManagedApiUrl(apiConfig.apiUrl) && await refusalIsIts(apiConfig.apiUrl, (apiConfig as InstanceConfig).endpointId)
  // Asking who answers takes time: a switch that replaced this one meanwhile owns the screen's refusal.
  if (!isCurrent()) return { apiConfig, hostConfig, apiConnected, apiAuthenticated, localRefusal: false }

  // KAN-12536: a 403 from a printer's own address is a request that carried no Muon3D session (Moonraker's own token
  // is not one), so the printer cannot know who is asking: a Viewer on its network is refused there and still reaches
  // it through the account. It is not "no access". The caller gets it as `localRefusal` and tries the account route;
  // `localSession.refused` (what the connecting screen shows as "no access") is only ever set by a refusal of a
  // request that carried the session (the account route, or the secure name's retry), and a new attempt clears it.
  // Through Muon3D the database may be Owner-only while the socket works, so a refusal there says nothing either.
  localSession.refused = null
  // After a switch, a page of the old printer becomes the same page of this
  // one: the address always names the printer shown.
  const nextRoute = routeAfterInit(router.currentRoute, { slug: activeSlug(), isActive: isActiveSlug })
  if (nextRoute) router.replace(nextRoute).catch(() => {})

  // Learn the printer's own slug (its name and serial suffix), and correct an
  // address made before it was known, such as one from a saved IP.
  // KAN-12763: started on its secure name, so the plain address it once used is no longer a choice that stands.
  if (apiConnected && isSecureName(apiConfig.apiUrl)) rememberByAddress((apiConfig as InstanceConfig).endpointId, null)
  if (apiConnected && apiAuthenticated) {
    learnActiveIdentity().then(() => correctAddress(router)).catch(() => {})
  }

  return { apiConfig, hostConfig, apiConnected, apiAuthenticated, localRefusal }
}
