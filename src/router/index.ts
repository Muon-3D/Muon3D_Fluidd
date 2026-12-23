import Vue from 'vue'
import VueRouter, { type NavigationGuard, type RouteConfig, type Route } from 'vue-router'
import { applyLegacyHash } from './legacyHash'
import { readSignedOut } from '@/services/account/signed-out-note'
import { activeSlugNow, foreignSlugNow } from './printerSlugSource'
import { noteAccountEntry } from '@/services/account/came-from'
import { PRINTER_PAGE_PATHS } from './printerPagePaths'
import { handleStaleChunk } from '@/util/asset-recovery'
import { ROUTE_SLUG_PATTERN } from '@/services/printer-pages/slug'
import { helpEnabled } from '@/services/flags'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { carriedQueryAndHash, withQueryAndHash } from '@/services/account/redirect-suffix'
import { ADMIN_URL, accountPageUrl, accountsEmailLinkUrl } from '@/services/account/links'
import { accountsOrigin, accountsSignInEnabled } from '@/services/muon-cloud/accounts'
import { safeContinue, safeReturnTo, startCentralSignIn } from '@/services/muon-cloud/centralLogin'
import Updating from '@/views/Updating.vue'
import { isStaleChunkError, reloadForNewBuild } from '@/util/stale-build'

// Views. Every route is lazy (KAN-525) but Updating, which stays in the main
// chunk: while the printer restarts into an update it can't serve a chunk.
// The lazy ones that open printers must be lazy (a static import is a cycle:
// they reach services/printer-pages, which reaches this router); now all are.
const Overview = () => import('@/components/foreign/OverviewRoute.vue')
const Console = () => import('@/views/Console.vue')
const GcodePreview = () => import('@/views/GcodePreview.vue')
const Jobs = () => import('@/components/foreign/JobsRoute.vue')
const Tune = () => import('@/views/Tune.vue')
const Control = () => import('@/views/Control.vue')
const Maintenance = () => import('@/views/Maintenance.vue')
const Diagnostics = () => import('@/views/Diagnostics.vue')
const Lighting = () => import('@/views/Lighting.vue')
const History = () => import('@/views/History.vue')
const Timelapse = () => import('@/views/Timelapse.vue')
const Configure = () => import('@/views/Configure.vue')
const Settings = () => import('@/views/Settings.vue')
const PrinterConnection = () => import('@/views/PrinterConnection.vue')
const Camera = () => import('@/components/foreign/CameraRoute.vue')
const NotFound = () => import('@/views/NotFound.vue')
const Login = () => import('@/views/Login.vue')
const LinkLanding = () => import('@/views/LinkLanding.vue')
const JoinLanding = () => import('@/views/JoinLanding.vue')
const PrintHandoff = () => import('@/views/PrintHandoff.vue')

Vue.use(VueRouter)

// A cloud printer is never asked for Moonraker's login (auth/logout).
const isAuthenticated = () => (
  router.app.$store.getters['auth/getAuthenticated'] ||
  !router.app.$store.state.socket.apiConnected ||
  isManagedApiUrl(router.app.$store.state.config.apiUrl)
)

/** The current printer's page, or Printers with no printer. */
const printerHome = () => {
  const slug = activeSlugNow()
  return slug ? `/${slug}` : '/'
}

const defaultRouteConfig: Partial<RouteConfig> = {
  beforeEnter: (to, from, next) => {
    const foreignRedirect = foreignPageRedirect(to)
    if (foreignRedirect) return next(foreignRedirect)
    // A page for another printer opens that printer (services/printer-pages):
    // whether it wants a password is that printer's to say, not this one's.
    if (to.params.printer && to.params.printer !== activeSlugNow()) {
      next()
    } else if (isAuthenticated()) {
      next()
    } else {
      next('/login')
    }
  },
  meta: {
    fileDropRoot: 'gcodes'
  }
}

function foreignPageRedirect (to: Route): string | null {
  return foreignSlugNow(to.params.printer) && !['Overview', 'Jobs', 'Slice', 'Camera'].includes(String(to.name))
    ? `/${to.params.printer}`
    : null
}

function signInReturnTo (value: unknown): string {
  if (typeof value !== 'string') return '/'
  const path = safeReturnTo(value)
  // Check the browser's normalized path as well, so dot segments cannot hide a sign-in loop.
  const { pathname } = new URL(path, window.location.origin)
  const authPath = /^\/(?:sign-in|callback|auth(?:\/|$)|(?:oauth2?|oidc|sso)\/callback|(?:authorize|handoff|logout)(?:\/|$))/i
  return authPath.test(path) || authPath.test(pathname) ? '/' : path
}

/** One printer's pages: /boxwood-367a, /boxwood-367a/jobs (U1). */
const P = `/:printer(${ROUTE_SLUG_PATTERN})`

const printerRoutes: Array<RouteConfig> = [
  {
    path: `${P}/print`,
    name: 'Print hand-off',
    component: PrintHandoff,
    meta: { printerIndependent: true, frame: 'printer' }
  },
  {
    path: P,
    name: 'Overview',
    component: Overview,
    ...defaultRouteConfig
  },
  {
    path: `${P}/console`,
    name: 'Console',
    component: Console,
    ...defaultRouteConfig
  },
  {
    path: `${P}/jobs`,
    name: 'Jobs',
    component: Jobs,
    ...defaultRouteConfig
  },
  {
    path: `${P}/control`,
    name: 'Control',
    component: Control,
    ...defaultRouteConfig
  },
  {
    path: `${P}/lighting`,
    name: 'Lighting',
    component: Lighting,
    ...defaultRouteConfig
  },
  {
    path: `${P}/maintenance`,
    name: 'Maintenance',
    component: Maintenance,
    ...defaultRouteConfig
  },
  {
    path: `${P}/tune`,
    name: 'Tune',
    component: Tune,
    ...defaultRouteConfig
  },
  {
    path: `${P}/diagnostics`,
    name: 'Diagnostics',
    component: Diagnostics,
    ...defaultRouteConfig
  },
  {
    path: `${P}/timelapse`,
    name: 'Timelapse',
    component: Timelapse,
    ...defaultRouteConfig,
    meta: {
      fileDropRoot: 'timelapse'
    }
  },
  {
    path: `${P}/history`,
    name: 'History',
    component: History,
    ...defaultRouteConfig
  },
  // Wi-Fi and System are sections of Settings with pages of their own: they
  // open inside it, its list beside them (views/Settings.vue).
  {
    path: `${P}/wifi`,
    name: 'Wifi',
    component: Settings,
    ...defaultRouteConfig
  },
  {
    path: `${P}/system`,
    name: 'System',
    component: Settings,
    ...defaultRouteConfig
  },
  {
    // The printer updating. In the main chunk, not lazy: while the printer
    // restarts it can't serve a chunk (above).
    path: `${P}/updating`,
    name: 'Updating',
    component: Updating,
    ...defaultRouteConfig
  },
  {
    // The Muon3D Slicer in a frame (views/Slice.vue). Lazy, so the slicer's
    // host loads only here. Its frame, with the person's plates, stays while
    // Fluidd switches printer (init.ts keeps this route then). No
    // fileDropRoot: a model dropped here is the slicer's, not an upload.
    path: `${P}/slice`,
    name: 'Slice',
    component: () => import('@/components/foreign/SliceRoute.vue'),
    beforeEnter: defaultRouteConfig.beforeEnter,
    meta: {
      printerIndependent: true,
      keepOnPrinterSwitch: true,
      // The printer's page all the same: the rail and the E-STOP stay (KAN-511).
      frame: 'printer',
      // The slicer is framed with no Control layout mode (KAN-550).
      noMode: true,
      // The slicer fills the page under the bar, beside the rail.
      fullPage: true
    }
  },
  {
    // Your Library (KAN-521): the prints saved from Slice, the account's, so
    // the same whichever printer is open, drawn beside its rail. Lazy, as
    // Printers is: Print on… opens printers, and the services that do import
    // the router.
    path: `${P}/library`,
    name: 'Library',
    component: () => import('@/views/Library.vue'),
    meta: {
      printerIndependent: true,
      frame: 'printer'
    }
  },
  {
    // One print: its picture, your printers, its versions.
    path: `${P}/library/:item`,
    name: 'Library print',
    component: () => import('@/views/LibraryPrint.vue'),
    meta: {
      printerIndependent: true,
      frame: 'printer'
    }
  },
  {
    // Your account (KAN-532) is its own top-level page, never inside a
    // printer's view (Jack, 6 Nov): an old printer-scoped address opens it
    // there. The page keeps a way back to the printer that is open.
    path: `${P}/account/:section?`,
    name: 'Account under a printer',
    redirect: to => ({ path: to.params.section ? `/account/${to.params.section}` : '/account', query: to.query, hash: to.hash })
  },
  {
    path: `${P}/configure`,
    name: 'Configuration',
    component: Configure,
    ...defaultRouteConfig,
    meta: {}
  },
  {
    path: `${P}/settings`,
    name: 'Settings',
    component: Settings,
    ...defaultRouteConfig
  },
  {
    // Settings > Printers > name > Connection (KAN-9362): flat and printer-scoped, like Wi-Fi and System.
    path: `${P}/connection`,
    name: 'Connection',
    component: PrinterConnection,
    ...defaultRouteConfig
  },
  {
    path: `${P}/camera/:cameraId?`,
    name: 'Camera',
    component: Camera,
    ...defaultRouteConfig
  },
  {
    path: `${P}/preview`,
    name: 'Gcode Preview',
    component: GcodePreview,
    ...defaultRouteConfig
  }
]

/**
 * An address from before a page per printer (/jobs, /settings#auth, a PWA
 * shortcut): the same page of the printer Fluidd is on, or Printers when it
 * is on none.
 */
const toPrinterPage = ({ path, query, hash }: Pick<Route, 'path' | 'query' | 'hash'>) => {
  const slug = activeSlugNow()
  return slug ? { path: `/${slug}${path}`, query, hash } : '/'
}

/**
 * The Library under the printer Fluidd is on, when it is opened from one of
 * that printer's own pages: /library is /boxwood-367a/library, so its rail and
 * printer stay beside it. From anywhere else (All printers, the account, a
 * direct address) it opens at its own route with no printer: the Library is
 * the account's and needs none (KAN-3599).
 */
const toLibraryOfActivePrinter: NavigationGuard = (to, from, next) => {
  const slug = activeSlugNow()
  if (slug && from.params.printer === slug) next({ path: `/${slug}${to.path}`, query: to.query, hash: to.hash })
  else next()
}

// /slice and the Library have pages of their own with no printer (the slicer
// exports without one; the Library is the account's).
const LEGACY_PRINTER_PAGES = [
  ...PRINTER_PAGE_PATHS.filter(path => !['/slice', '/camera', '/library', '/account'].includes(path)),
  '/camera',
  '/camera/:cameraId'
]

const HELP_AREA = '/help/:area(account|printer|prints|control|app|library|warranty)'
const helpMeta = { printerIndependent: true }
const HelpTriage = () => import('@/views/help/HelpTriage.vue')

const helpRoutes: RouteConfig[] = [
  {
    path: '/help',
    name: 'HelpHome',
    component: () => import('@/views/help/HelpHome.vue'),
    meta: helpMeta
  },
  {
    path: '/help/assistant',
    name: 'HelpAssistant',
    component: () => import('@/views/help/HelpAssistant.vue'),
    meta: helpMeta
  },
  {
    path: '/help/warranty/new',
    name: 'WarrantyNew',
    component: () => import('@/views/help/WarrantyNew.vue'),
    meta: helpMeta
  },
  {
    path: '/help/warranty/:claimId(W-[0-9A-HJKMNP-TV-Z]{5})',
    name: 'WarrantyClaim',
    component: () => import('@/views/help/WarrantyClaim.vue'),
    meta: helpMeta
  },
  {
    path: HELP_AREA,
    name: 'HelpTriage',
    component: HelpTriage,
    meta: helpMeta
  },
  {
    // SPEC 8.0 calls both paths HelpTriage. Vue Router needs distinct names for the two records.
    path: `${HELP_AREA}/:topic`,
    name: 'HelpTriageTopic',
    component: HelpTriage,
    meta: helpMeta
  },
  {
    path: `${HELP_AREA}/:topic/:fix`,
    name: 'HelpFix',
    component: () => import('@/views/help/HelpFix.vue'),
    meta: helpMeta
  },
  {
    path: '/help/:rest(.*)*',
    name: 'HelpNotFound',
    component: () => import('@/views/help/HelpNotFound.vue'),
    meta: helpMeta
  }
]

const routes: Array<RouteConfig> = [
  {
    path: '/admin',
    name: 'Admin',
    component: () => import('@/views/Admin.vue'),
    // KAN-9664: admin.muon3d.com is canonical. A printer's own Control keeps today's page.
    beforeEnter: (_to, _from, next) => {
      if (!accountsSignInEnabled()) return next()
      window.location.replace(ADMIN_URL)
      next(false)
    },
    meta: { printerIndependent: true }
  },
  {
    // Every printer: printing now, your groups, those found on this network
    // and those offline, and a welcome with none. A printer's own address
    // opens that printer instead (U2): see main.ts. Loaded on its own: it
    // lists printers through the services that open them, and those import
    // the router (activate -> init -> router), so a static import here is a
    // cycle, and the page's pictures stay out of every printer page's load.
    path: '/',
    name: 'Printers',
    component: () => import('@/views/Printers.vue'),
    // KAN-532: the console's /logout comes back here; a tab that has just
    // signed out goes on to say so.
    beforeEnter: (to, from, next) => (readSignedOut() ? next({ path: '/signed-out', replace: true }) : next()),
    meta: {
      printerIndependent: true
    }
  },
  {
    // The fleet is the Printers page now.
    path: '/fleet',
    redirect: '/'
  },
  {
    path: '/welcome',
    redirect: '/'
  },
  {
    path: '/print',
    name: 'Print hand-off (no printer)',
    component: PrintHandoff,
    meta: { printerIndependent: true }
  },
  // Your Library (KAN-521) with no printer open: with one, the same pages
  // under that printer, so the rail and the printer stay beside it.
  {
    path: '/library',
    name: 'Library (no printer)',
    component: () => import('@/views/Library.vue'),
    beforeEnter: toLibraryOfActivePrinter,
    meta: {
      printerIndependent: true
    }
  },
  {
    path: '/library/:item',
    name: 'Library print (no printer)',
    component: () => import('@/views/LibraryPrint.vue'),
    beforeEnter: toLibraryOfActivePrinter,
    meta: {
      printerIndependent: true
    }
  },
  // KAN-532: the pages the console's emails open (its links are
  // /#/account/<page>?token=, which legacyHash turns into these paths), and
  // signing out. No printer chrome, like /sign-in; before /account/:section?.
  {
    path: '/account/verify-email',
    name: 'Email link',
    component: () => import('@/views/AccountEmailLink.vue'),
    // KAN-9664: the accounts host owns this page. The token moves to the fragment.
    beforeEnter: (to, _from, next) => {
      if (!accountsSignInEnabled()) return next()
      window.location.replace(accountsEmailLinkUrl('verify-email', to.query.token))
      next(false)
    },
    meta: {
      printerIndependent: true
    }
  },
  {
    path: '/account/reset-password',
    name: 'Password link',
    component: () => import('@/views/AccountEmailLink.vue'),
    // KAN-9664: the accounts host owns this page. The token moves to the fragment.
    beforeEnter: (to, _from, next) => {
      if (!accountsSignInEnabled()) return next()
      window.location.replace(accountsEmailLinkUrl('reset-password', to.query.token))
      next(false)
    },
    meta: {
      printerIndependent: true
    }
  },
  {
    path: '/sign-out',
    name: 'Sign out',
    component: () => import('@/views/SignOut.vue'),
    meta: {
      printerIndependent: true
    }
  },
  {
    path: '/signed-out',
    name: 'Signed out',
    component: () => import('@/views/SignedOut.vue'),
    meta: {
      printerIndependent: true
    }
  },
  {
    path: '/settings/:section(appearance|library|plan|community)',
    name: 'Account settings',
    props: true,
    component: () => import('@/views/ControlPreferences.vue'),
    meta: { printerIndependent: true }
  },
  // Account management is independent of the sign-in rollout and the active printer.
  {
    path: '/account/:section?',
    name: 'Account (no printer)',
    beforeEnter: (to, _from, next) => {
      const target = accountPageUrl(to.params.section)
      if (target.startsWith('/settings/')) {
        return next({ path: target, query: to.query, hash: to.hash, replace: true })
      }
      window.location.replace(withQueryAndHash(target, carriedQueryAndHash(to)))
      next(false)
    },
    meta: {
      printerIndependent: true
    }
  },
  {
    path: '/link',
    name: 'Link a printer',
    component: LinkLanding,
    meta: {
      printerIndependent: true
    }
  },
  {
    // An invite link (AB-CON-1): the console sends /j/<code> here.
    path: '/join',
    name: 'Join a printer',
    component: JoinLanding,
    meta: {
      printerIndependent: true
    }
  },
  {
    // The console's sign-in page (WEB-12): /authorize sends a browser with no
    // session here with `continue`. Lazy, and mounted without appInit.
    path: '/sign-in',
    name: 'Sign in',
    component: () => import('@/views/SignIn.vue'),
    // KAN-9664: sign-in is the central flow. A `continue` (an /authorize path) is followed on the accounts host.
    beforeEnter: async (to, _from, next) => {
      if (!accountsSignInEnabled()) return next()
      const target = safeContinue(to.query.continue)
      if (target) {
        window.location.replace(`${accountsOrigin()}${target}`)
      } else {
        try {
          await startCentralSignIn({ silent: false, returnTo: signInReturnTo(to.query.returnTo) })
        } catch {
          return next()
        }
      }
      next(false)
    },
    meta: {
      printerIndependent: true
    }
  },
  {
    // KAN-9320: the page the printer's "type on your phone" QR opens. Standalone: no
    // printer list, and on the printer's own origin no sign-in (first-run set-up).
    path: '/type',
    name: 'type',
    component: () => import('@/views/TypeOnPhone.vue'),
    meta: {
      printerIndependent: true,
      keepOnPrinterSwitch: true
    }
  },
  {
    // "Set up here" (KAN-13103): find the printer and set it up, and nothing else.
    path: '/setup/find',
    name: 'setup-find',
    component: () => import('@/views/SetupFind.vue'),
    props: route => ({ id: route.query.id, p: route.query.p, from: route.query.from }),
    meta: {
      printerIndependent: true
    }
  },
  {
    // The door to first-run set-up: the address people see (muon3d.com/setup forwards here), and what a
    // phone's captive-portal window opens on the printer. Get the app, or "Set up here". Lazy, so it paints
    // before the rest of Fluidd loads, and printer-independent, so it renders before any socket.
    path: '/setup',
    name: 'setup',
    component: () => import('@/views/NewPrinter.vue'),
    props: route => ({ p: route.query.p, from: route.query.from }),
    meta: {
      printerIndependent: true
    }
  },
  {
    // The start of set-up for a printer that is not set up yet (KAN-9303,
    // frame 2.22f). `id` is the printer's 4-hex identity suffix (Moonraker
    // /server/muon/identity, as in "Boxwood · 367A"), lowercased, compared
    // case-insensitively. `?from=hotspot` marks arrival through the printer's
    // own hotspot (KAN-9302 builds on it).
    // MuonOS (KAN-9476) greps the built dist for the literal string
    // `printers/new/:id` to switch its hotspot redirect on: keep the path one
    // literal that starts with '/printers/new/:id', never built by concatenation
    // or from split constants. The id must be 4 hex characters; anything else
    // falls through to the not-found page.
    path: '/printers/new/:id([0-9a-fA-F]{4})',
    name: 'new-printer',
    component: () => import('@/views/NewPrinter.vue'),
    props: route => ({ id: route.params.id, from: route.query.from }),
    meta: {
      printerIndependent: true
    }
  },
  {
    // The page behind the printer's QR code (KAN-13103): get the app, or set up here. `p` is the first 16 digits of
    // the printer's EndpointId (public; no key). The same page serves on the printer's own Wi-Fi at 10.42.0.1/new.
    path: '/new',
    name: 'new-printer-app',
    component: () => import('@/views/NewPrinter.vue'),
    props: route => ({ p: route.query.p, from: route.query.from }),
    meta: {
      printerIndependent: true
    }
  },
  {
    // The slicer works with no printer too (export only).
    path: '/slice',
    name: 'Slice (no printer)',
    component: () => import('@/views/Slice.vue'),
    beforeEnter: (to, from, next) => {
      const slug = activeSlugNow()
      if (slug) next({ path: `/${slug}/slice`, query: to.query, hash: to.hash })
      else next()
    },
    meta: {
      printerIndependent: true,
      keepOnPrinterSwitch: true,
      noMode: true,
      fullPage: true
    }
  },
  {
    // The printer's own user login (Moonraker), for the printer Fluidd is on.
    path: '/login',
    name: 'Login',
    component: Login,
    beforeEnter: (to, from, next) => {
      if (isAuthenticated()) {
        next(printerHome())
      } else {
        next()
      }
    },
    meta: {
      fillHeight: true
    }
  },
  {
    // /slicer is the network's, not Control's: the printer's nginx serves the
    // Muon3D Slicer there (http://muon3d.local/slicer, the one address typed
    // to slice and print on a printer). A link or push to it inside Control
    // leaves for the server, in this tab, instead of landing on the 404 page.
    // A first load of /slicer/ that got Control's index.html means this server
    // has no slicer: show the 404, never navigate again (that would loop).
    path: '/slicer/:rest*',
    name: 'Slicer (the server)',
    component: NotFound,
    beforeEnter: (to, from, next) => {
      const here = from.matched.length > 0 || from.name != null
      if (!here && to.path !== '/slicer') return next()
      next(false)
      window.location.replace((to.path === '/slicer' ? '/slicer/' : to.path) + to.fullPath.slice(to.path.length).split('#')[0])
    }
  },
  {
    path: `${P}/settings/macros/:id`,
    redirect: to => ({ name: 'Settings', params: { printer: to.params.printer }, query: to.query, hash: '#macros' })
  },
  {
    path: '/settings/macros/:id',
    redirect: to => toPrinterPage({ path: '/settings', query: to.query, hash: '#macros' })
  },
  ...LEGACY_PRINTER_PAGES.map(path => ({ path, redirect: toPrinterPage })),
  ...printerRoutes,
  ...(helpEnabled() ? helpRoutes : []),
  {
    path: '*',
    name: '404',
    component: NotFound,
    // Not a printer's page: without this the connection screen read an unknown
    // path as an unreachable printer (KAN-9335).
    meta: { printerIndependent: true }
  }
]

// Before the router reads the address: an old hash address (/#/jobs, the
// printer's /setup redirect to /#/setup) becomes the path it now is.
applyLegacyHash()

// Path addresses (/jobs, /link?code=), served from the root of the host. The
// printer's nginx and the console answer a navigation they have no file for
// with index.html, and the service worker does too once installed.
const router = new VueRouter({
  mode: 'history',
  base: '/',
  routes,
  scrollBehavior: (to, from, savedPosition) => {
    if (savedPosition) return savedPosition
    // Settings' sections are its anchors: one opens at the top, in place of the last.
    if (to.name === 'Settings' && from.name === 'Settings') {
      // Materials' two tabs are the same page: switching keeps where it is scrolled to.
      const tabs = ['#presets', '#presets-yours']
      if (to.path === from.path && tabs.includes(to.hash) && tabs.includes(from.hash)) return { x: window.scrollX, y: window.scrollY }
      return { x: 0, y: 0 }
    }
    if (to.hash) {
      return {
        selector: to.hash,
        offset: { x: 0, y: 60 },
        behavior: 'smooth'
      }
    }
    return { x: 0, y: 0 }
  }
})

// Account remembers the printer page it was opened from, for its way back.
router.afterEach((to, from) => noteAccountEntry(to, from))

// Where the navigation in flight is going, for a stale build's reload to land on.
let pendingTarget: string | undefined

router.beforeEach((to, from, next) => {
  pendingTarget = to.fullPath
  const foreignRedirect = foreignPageRedirect(to)
  if (foreignRedirect) return next(foreignRedirect)
  router.app?.$store.commit('config/setContainerColumnCount', 2)
  next()
})

// KAN-562: every route is lazy, so a tab still running the build before a
// deploy fails to load the next page it opens, and callers that swallow the
// rejected push make that "nothing happens". Load the page afresh instead.
router.onError((error) => {
  if (isStaleChunkError(error)) handleStaleChunk(() => reloadForNewBuild(pendingTarget))
})
window.addEventListener('vite:preloadError', (event) => {
  // KAN-9641: the guarded refresh-and-reload (60 s, never in dev) is the only reload path in a build; the per-build reload is the fallback only where there is no bootstrap.
  if (handleStaleChunk(() => reloadForNewBuild(pendingTarget))) event.preventDefault()
})

declare module 'vue-router' {
  interface RouteMeta {
    fillHeight?: boolean
    fileDropRoot?: string
    printerIndependent?: boolean
    /** A printer switch (appInit) leaves this route where it is instead of going to the dashboard. */
    keepOnPrinterSwitch?: boolean
    /** 'printer': drawn as the printer's page (the rail, the E-STOP) though it works without one. */
    frame?: 'printer'
    /**
     * Another app framed here (Slice, later Design), which receives no Control layout mode.
     * Embedded Slice deliberately has no Control layout mode (KAN-550).
     */
    noMode?: boolean
    /**
     * Another app framed here fills the page: the whole width and height under the bar, beside the rail, with no
     * page padding or width limit (App.vue). Slice: one slicer, the same as slicer.muon3d.com's, drawn as the page.
     */
    fullPage?: boolean
  }
}

export default router
