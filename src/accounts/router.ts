import Vue from 'vue'
import VueRouter, { type RouteConfig } from 'vue-router'
Vue.use(VueRouter)

const NotFound = () => import('./views/NotFound.vue')

// A failed chunk load (offline, stale deploy) must not hang navigation: treat it as "no session" so the guard sends the person to sign-in.
async function fromSession<T> (read: (session: typeof import('./services/session')) => T) {
  try {
    return await read(await import('./services/session'))
  } catch {
    return undefined
  }
}

const pendingSession = (s: typeof import('./services/session')) => s.getPendingSession()

const routes: RouteConfig[] = [
  // The bare address, and where the console sends the browser after POST /logout (KAN-12597). The decision loads on demand,
  // to stay out of the initial bundle; a chunk that does not load means sign-in.
  {
    path: '/',
    // `replace`: Back must not land on `/` and be sent forward again.
    beforeEnter: async (to, _from, next) => next({ path: await fromSession(s => s.home(to.query)) ?? '/signin', query: to.query, replace: true })
  },
  {
    path: '/signin',
    name: 'SignIn',
    component: () => import('./views/SignIn.vue'),
    // KAN-13151: staff on their way to Admin, Fleet or Observability get the staff page. A chunk that does not load means this page.
    beforeEnter: async (to, _from, next) => {
      const query = to.query.client || to.query.return
        ? await import('./services/staff').then(staff => staff.staffSignIn(to.query), () => null)
        : null
      return query ? next({ path: '/confirm', query, replace: true }) : next()
    }
  },
  // KAN-9877: where `/authorize` returns the account pages' own OAuth sign-in (client `accounts`). Never under /oauth/: nginx sends that to the console.
  {
    path: '/auth/callback',
    // Synchronously, before the page's chunk is fetched or anything is rendered: what the address carries (`code`, `state`, `error`)
    // is kept on the route and taken off the address. The page switches the referrer off (this file is in the first-paint bundle).
    // The router writes the full path back to the address once it settles, so the guard redirects to the bare path too.
    beforeEnter: (to, _from, next) => {
      const q = location.search
      if (!q) return next()
      to.meta!.q = q
      history.replaceState(history.state, '', to.path)
      next({ path: to.path, replace: true })
    },
    component: () => import('./views/AuthCallback.vue')
  },
  { path: '/signin/finish', name: 'SignInFinish', component: () => import('./views/SignInFinish.vue') },
  // KAN-9601: the mailed link (`#token=`) and the six-digit code both land here.
  { path: '/reset-password', component: () => import('./views/ResetPassword.vue') },
  // KAN-9663: the mailed address-confirmation link (moved here from Control's /account/verify-email).
  { path: '/verify-email', component: () => import('./views/VerifyEmail.vue') },
  { path: '/signup', name: 'SignUp', component: () => import('./views/SignUp.vue') },
  {
    path: '/signup/verify',
    name: 'SignUpVerify',
    component: () => import('./views/SignUpVerify.vue'),
    // The session lives in page memory only. A reload loses it, so the person signs in again (SPEC 4.2).
    // The guard loads the session module on demand so it stays out of the initial bundle.
    beforeEnter: async (to, _from, next) => (await fromSession(pendingSession))
      ? next()
      : next({ path: '/signin', query: { ...to.query, verify: '1' } })
  },
  {
    path: '/welcome',
    name: 'Welcome',
    component: () => import('./views/Welcome.vue'),
    beforeEnter: async (to, _from, next) => (await fromSession(pendingSession)) ? next() : next({ path: '/signin', query: to.query })
  },
  { path: '/link', name: 'Link', component: () => import('./views/Link.vue') },
  { path: '/link/cancelled', name: 'LinkCancelled', component: () => import('./views/LinkCancelled.vue') },
  { path: '/legal/:doc', name: 'LegalPage', component: () => import('./views/legal/LegalPage.vue') },
  {
    path: '/sign-in',
    redirect: to => ({ path: '/signin', query: to.query, hash: to.hash })
  },
  {
    path: '/account/appearance',
    name: 'AccountAppearanceRedirect',
    async beforeEnter (to, _from, next) {
      try {
        const { appearanceUrl } = await import('./appearance-redirect')
        window.location.replace(appearanceUrl(to))
        next(false)
      } catch (error) {
        next(error as Error)
      }
    }
  },
  {
    path: '/account',
    component: () => import('./views/account/AccountShell.vue'),
    children: [
      { path: '', component: () => import('./views/account/AccountOverviewPage.vue') },
      { path: 'profile', component: () => import('./views/account/AccountProfilePage.vue') },
      { path: 'security', component: () => import('./views/account/AccountSecurityPage.vue') },
      { path: 'sessions', component: () => import('./views/account/AccountSessionsPage.vue') },
      { path: 'devices', redirect: '/account/sessions' },
      { path: 'apps', component: () => import('./views/account/AccountAppsPage.vue') },
      { path: 'tokens', component: () => import('./views/account/AccountTokensPage.vue') },
      { path: 'printers', component: () => import('./views/account/AccountPrintersPage.vue') },
      { path: 'privacy', component: () => import('./views/account/AccountPrivacyPage.vue') },
      { path: 'data', redirect: '/account/privacy' },
      { path: 'delete', redirect: '/account/privacy#delete' },
      { path: 'notifications', component: () => import('./views/account/AccountNotificationsPage.vue') }
    ]
  },
  { path: '/confirm', name: 'Confirm', component: () => import('./views/Confirm.vue') },
  { path: '/staff-only', name: 'StaffOnly', component: () => import('./views/StaffOnly.vue') },
  ...(import.meta.env.DEV || import.meta.env.VITE_ACCOUNTS_E2E
    ? [{ path: '/__layout', name: 'LayoutProbe', component: () => import('./views/__dev__/LayoutProbe.vue') }]
    : []),
  { path: '*', name: 'NotFound', component: NotFound }
]

const router = new VueRouter({
  mode: 'history',
  base: '/',
  routes
})

export default router
