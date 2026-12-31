// A return from accounts is taken off the address before anything else runs (KAN-7197).
import './services/muon-cloud/early-callback'
import './services/scrub-printer-credentials'

// Styles
import '@/scss/global.scss'

// Global Registrations
import './registerComponentHooks'
import './setupConsola'

// Common, 1st party.
import Vue from 'vue'
import { Globals } from './globals'
import i18n from '@/plugins/i18n'
import router from './router'
import store from './store'
import { consola } from 'consola'

// 3rd party.
import vuetify from './plugins/vuetify'
import VueMeta from 'vue-meta'

// Init.
import { holdForSetup, setupHolds } from './services/muon-setup/connection'
import { appInit } from './init'
import { deferred } from './services/muon-cloud/deferred-open'
import { observeDeletionState } from './services/muon-cloud/deletion'
import { initCloud, onPrinterUnlinked, reconcileStoredSession, cloudState } from './services/muon-cloud/state'
import { setPageBusyCheck } from './services/muon-cloud/centralLogin'
import { askAgainWhenSeen, startSession } from './services/startup/session-start'
import { activateCloudPrinter, activateLocalPrinter, cancelActivation, forgetManagedInstance, forgetUnlinkedPrinter } from './services/muon-cloud/activate'
import { connectInPlace, openFailureLine, permissionLine } from './services/muon-cloud/connect-in-place'
import { localSession } from './services/muon-cloud/local-session'
import { tryAccountAfterLocalRefusal } from './services/muon-cloud/account-fallback'
import { connectedEndpointId } from './services/people-access/identity'
import { currentOpenGeneration, sinceAllPrinters } from './services/printer-pages/generation'
import { answersPlain, connectByAddress, directFailure } from './services/muon-cloud/direct-address'
import { leavePageAfterStops } from './services/control/leave-page'
import { askAfterOpen, askBeforeReconnect } from './services/control/after-open'
import {
  activeSlug,
  installPrinterPages,
  isActiveSlug,
  isPrintersOwnPage,
  learnActiveIdentity,
  openPrinterAt, slugForInstance,
  ownPageHome,
  preferSavedPrinterFor,
  printerPagesState
} from './services/printer-pages'
import { isTransportApiUrl } from './services/muon-cloud/origin'
import { httpClientActions } from './api/httpClientActions'
import type { SetupState } from './services/muon-setup/types'
import { atWork, holdsFirstPage, installSetupFirst } from './services/muon-setup/waiting'
import { readIdentity } from './services/muon-setup/route'
import type { InitConfig } from './store/config/types'

// Import plugins
import { HttpClientPlugin } from './plugins/httpClient'
import { FiltersPlugin } from './plugins/filters'
import { SocketPlugin } from './plugins/socketClient'
import { ColorSetPlugin } from './plugins/colorSet'
import { ConfirmPlugin } from './plugins/confirm'

// Main App component
import { controlRoot } from './services/suite/control-root'
import { LOADER_ID, setLoaderProgress, startupState } from './services/startup/loader'
import { readSnapshot, renderCachedState } from './services/startup/snapshot'
import { afterFirstPaint, fetchFirstPage, fetchOnPointing, prefetchRoutes } from './services/startup/idle'
import { retireProStorage } from './services/retired-storage'
import { firstPaintEnabled } from './services/flags'
import { startFirstPaint } from './services/startup/first-paint/state'

// Register global directives.
import Blur from '@/directives/blur'
import { restoreUiStyle } from '@/util/ui-style'
import { followStartup } from '@/services/startup/heard'
import { loadForeignRecords, startFirstRead } from './services/foreign-printers/load'
import { isHostedControl } from '@/services/panel-keyboard'
import { followMotionSetting } from '@/services/m1-3d/device-settings'

// A late import can still start this page while a retry is offered.
// Install the departure guard even if navigation already won.
const startup = window.muonStartup
if (startup) {
  startup.leave = leavePageAfterStops
  if (!startup.pending()) throw new Error('Startup no longer active')
  startup.progress?.()
}

// KAN-2198: no automatic sign-in trip away from a printer's page while a file is uploading to it.
setPageBusyCheck(() => store.state.files.uploads.length > 0)

// The entry is evaluated: the loader's next mark (KAN-525).
retireProStorage()
// Library run reporting loads after first paint: it never delays startup (KAN-836).
afterFirstPaint(() => { import('./services/library/runs').then(m => m.observePrintRuns(store)) })
setLoaderProgress(0.8)

// What the printers last showed goes up while the socket connects; the
// loader's wordmark stays when there is none (/setup, /sign-in, first run).
const cachedSlot = document.querySelector<HTMLElement>(`#${LOADER_ID} .muon-loader__cached`)
// First paint (KAN-5929, flag) takes the whole first screen: the cached last state would sit under it.
startupState.cachedShown = !firstPaintEnabled() && !!cachedSlot && renderCachedState(cachedSlot, readSnapshot(), window.location.pathname, { $i18n: i18n })
if (startupState.cachedShown) document.getElementById(LOADER_ID)?.classList.add('muon-loader--cached')

// Directives...
Vue.directive('blur', Blur)

// v-chart component asynchronously loaded from a split chunk
Vue.component('EChart', () => import('./vue-echarts-chunk'))

// Use any Plugins
Vue.use(observeDeletionState)
Vue.use(FiltersPlugin)
Vue.use(VueMeta)
Vue.use(ColorSetPlugin, {})
Vue.use(ConfirmPlugin, {
  vuetify,
  i18n
})

Vue.use(HttpClientPlugin, {
  store
})

// import { AuxClientPlugin } from '@/plugins/auxClient'
// Vue.use(AuxClientPlugin, { store })

// A cloud printer is selected through a placeholder API address that Fluidd
// records as an instance. It must never be the instance Fluidd starts on.
forgetManagedInstance()

// An address that names a saved printer (/boxwood-367a/jobs) starts on it.
preferSavedPrinterFor(window.location.pathname, Globals.LOCAL_INSTANCES_STORAGE_KEY)

store.commit('config/setRestoredUiStyle', restoreUiStyle())

followMotionSetting()
followStartup(store)
window.muonTheme?.subscribe(() => store.dispatch('config/applyAppearance'))

// Behind VITE_CONTROL_FIRST_PAINT: the rim and the printed wordmark take the loader's place until start-up is done.
if (firstPaintEnabled()) startFirstPaint()

const mountApp = () => {
  if (startup && !startup.mount()) return
  Vue.config.productionTip = false
  new Vue({
    i18n,
    router,
    store,
    vuetify,
    render: (h) => h(controlRoot)
  }).$mount('#app')

  // The next pages are fetched ahead: the likely ones once this one stands still, any other when it is pointed at.
  router.onReady(() => {
    fetchOnPointing(router)
    prefetchRoutes().catch(() => {})
  })
}

// First-run setup, and the console's sign-in page (WEB-12), mount at once and
// never run appInit or initCloud (05 §2): neither needs a printer, and the
// sign-in page must not restore or start a Muon3D session of its own. appInit holds $mount for a probe of up to 5 s and loads
// the Moonraker database, and a failure there left the page blank for good.
// initCloud, with a Muon3D session stored for this origin, calls the console
// and loads the Iroh client: requests to the internet from a page that may
// reach only the printer, over mobile data on the hotspot (05 §7). The page
// runs its own client instead. The socket plugin is installed, unconnected,
// because the shell still refers to Vue.$socket.
// The router has already turned an old /#/setup address into /setup.
// /type (KAN-9320) is bare the same way when the printer serves it (first-run set-up, before any sign-in); on the
// console it needs the restored session for the encrypted route to the printer, so it runs the full init.
if (/^\/(?:setup|new|sign-in)(?:\/|$)/.test(window.location.pathname) || (/^\/type(?:\/|$)/.test(window.location.pathname) && !isHostedControl(window.location.hostname))) {
  Vue.use(SocketPlugin, { url: '', store })
  mountApp()
} else {
  bootControl()
}

/**
 * KAN-9666: on a hosted console origin the console may keep the session in an HttpOnly cookie. That is asked first (a
 * short, bounded question, nothing anywhere else), so a browser that already holds the cookie session starts signed
 * in. The first script asked it long before this one was here (start.ts, KAN-13770).
 */
function bootControl () {
  const session = startSession()
  // Only read local records here. Keep publication and connections behind the same session and appInit gates.
  const savedPrinters = startFirstRead()
  session.known.then(() => startApp(session.checked, savedPrinters))
}

function startApp (sessionCheck: Promise<void>, savedPrinters: ReturnType<typeof startFirstRead>) {
  if (startup && !startup.pending()) return
  startup?.progress?.()
  // The check at accounts and appInit run independently: even a stalled service
  // must not hold up mounting the app, its emergency stop included. initCloud
  // adopts its result later; until then a printer page opens nothing by its name
  // alone (sessionUnknown, KAN-13799).
  onPrinterUnlinked(forgetUnlinkedPrinter)
  // The first page's own chunk comes beside appInit; a warm load would otherwise wait for the router to ask for it.
  fetchFirstPage()
  appInit()
    .then(async (config: InitConfig) => {
      if (startup && !startup.pending()) return
      startup?.progress?.()
      consola.debug('Loaded App Configuration', config)
      // KAN-12618: read now, before anything awaits: a later open changes what is active.
      const loadGeneration = currentOpenGeneration()
      // The id of the printer the address was held to, not the saved record the store happens to mark active.
      const loadedId = (config.apiConfig as { endpointId?: string | null }).endpointId ?? null
      try {
        if (import.meta.env.DEV && new URLSearchParams(location.search).get('foreignDemo') === '1') {
          const { loadForeign } = await import('./services/foreign-printers/live')
          await loadForeign()
        } else {
          // KAN-9701: an IndexedDB that never answers must not hold up the mount. The first read waits 0.3 s;
          // then the app mounts with the saved browser-only printers marked as loading (not as none), and they
          // are merged in when the database answers.
          await loadForeignRecords(() => {
            import('./services/foreign-printers/live').then(live => live.connectLate()).catch(() => {})
            // An address that named one of them was waiting for it.
            const look = () => {
              const wanted = router.currentRoute?.params?.printer
              if (wanted && printerPagesState.missing === wanted) openPrinterAt(wanted).catch(() => {})
            }
            if (!holdForSetup('records', look)) look()
          }, undefined, savedPrinters())
        }
      } catch (e) {
        consola.debug('Could not load browser-only printers', e)
      }

      if (startup && !startup.pending()) return

      // Init the socket plugin
      Vue.use(SocketPlugin, {
        url: config.apiConfig.socketUrl,
        reconnectEnabled: true,
        holdRetry: () => setupHolds('reconnect'),
        reconnectInterval: Globals.SOCKET_RETRY_DELAY,
        store,
        stillThere: socketUrl => askBeforeReconnect(socketUrl, localSession.instance ?? store.getters['config/getCurrentInstance']),
        opened: (socketUrl, connection) => askAfterOpen(socketUrl, connection, localSession.instance ?? store.getters['config/getCurrentInstance'])
      })

      if (config.apiConfig.socketUrl && config.apiConnected && config.apiAuthenticated) {
        Vue.$socket.connect(config.apiConfig.socketUrl)
      }

      // The address names the printer Fluidd shows (/boxwood-367a/jobs).
      // Through Muon3D a printer counts as open once it has answered: a dial that hangs leaves its page to say so.
      const viaMuon3d = (id: string, mayTakeOver?: () => boolean) => activateCloudPrinter(id, { answerFirst: true, mayTakeOver })
      installPrinterPages(router, { activateLocalPrinter, activateCloudPrinter: viaMuon3d, cancelActivation, secure: { connectInPlace, permissionLine, openFailureLine, connectByAddress, answersPlain, directFailure } })

      // A printer's own address opens that printer's page from the first frame:
      // the list of every printer must never draw while the account restores.
      if (config.apiConnected && config.apiAuthenticated) {
        const home = ownPageHome(window.location.pathname, store.state.config.apiUrl, activeSlug())
        if (home) window.history.replaceState(window.history.state, '', home + window.location.search + window.location.hash)
      }

      // Where the set-up of a new printer is. No page is taken from anybody for it.
      installSetupFirst({
        router,
        apiUrl: () => store.state.config.apiUrl,
        idAt: url => url !== store.state.config.apiUrl ? '' : localSession.instance?.endpointId || localSession.instance?.learnedId || (isTransportApiUrl(url) ? cloudState.activePrinterId || '' : ''),
        printing: () => atWork(store.state.printer?.printer as Record<string, any> | undefined),
        stateAt: async url => url === store.state.config.apiUrl
          ? (await httpClientActions.get<{ result: SetupState }>('/server/muon/setup', { timeout: 3000 })).data?.result
          : null,
        suffixAt: url => readIdentity(url)
      })

      // Gone to All printers while the account was restored: nothing below moves the page away from there.
      const stayed = sinceAllPrinters()
      mountApp()

      // Restore the Muon3D account, then open the printer the address names
      // if it is an account one. A printer's own address opens its page.
      //
      // Wait for the first navigation: a lazy route is not the current route
      // until its chunk has loaded, and its meta decides here.
      const account = initCloud(sessionCheck)
      account.then(() => askAgainWhenSeen(reconcileStoredSession)).catch(() => {})
      account.then((returnTo) => router.onReady(async () => {
        // Back from the console's /authorize: go on where the sign-in started,
        // before anything below reads the current route.
        if (returnTo && returnTo !== '/' && stayed()) await router.replace(returnTo).catch(() => {})

        return restore()
      }))

      // The account can finish restoring after someone has begun set-up.
      async function restore () {
        if (holdForSetup('account', restore) || router.currentRoute.name === 'type') return

        // KAN-12618: the printer's own address refused the page's first request, which carried no Muon3D session: that is
        // no "no access". The account's printers are known now, so it is tried at once when the account holds it online.
        // A printer held on "Connect locally" is never moved onto Muon3D by a reload (KAN-12442).
        if (config.localRefusal) {
          const id = loadedId ?? await connectedEndpointId()
          const { routeMode } = await import('./services/muon-cloud/route-choice')
          if (holdForSetup('account', restore)) return
          if (!(id && routeMode(id) === 'lan')) await tryAccountAfterLocalRefusal({ printerId: id, apiUrl: config.apiConfig.apiUrl, isCurrent: () => currentOpenGeneration() === loadGeneration })
        }

        return openPage()
      }

      async function openPage () {
        if (holdForSetup('page', openPage)) return
        // KAN-12763: the last printer, left to its page because its secure name did not answer, is opened from any address.
        // Not once the person has opened something else while the account was restoring: that open stands.
        const last = deferred.printer && currentOpenGeneration() === loadGeneration ? deferred.printer : null
        const wanted = router.currentRoute.params.printer ?? (last ? slugForInstance(last) : undefined)
        if (wanted) {
          // The account's printers are known now: one of them may be it.
          if (!isActiveSlug(wanted)) openPrinterAt(wanted).catch((e) => consola.debug('Could not open the printer', e))
        } else if (stayed() && router.currentRoute.name === 'Printers' && isPrintersOwnPage(store.state.config.apiUrl)) {
          // U2: a printer's own address opens that printer, with Printers a
          // click away. The shared name (muon3d.local) and the console show
          // every printer.
          await learnActiveIdentity()
          if (holdForSetup('page', openPage)) return
          const slug = activeSlug()
          if (slug && !holdsFirstPage(store.state.config.apiUrl) && stayed() && router.currentRoute.name === 'Printers') router.replace(`/${slug}`).catch(() => {})
        }
      }
    })
    .catch((e) => {
      // A failed host read has already had its one fallback.
      if (startup) startup.giveUp()
      else document.getElementById(LOADER_ID)?.classList.add('muon-loader--failed')
      consola.debug('Error attempting to init App:', e)
    })
}
