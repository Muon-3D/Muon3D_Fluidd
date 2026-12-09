import Vue from 'vue'
import VueRouter, { type RouteConfig } from 'vue-router'
import { carriedQueryAndHash } from '@/services/account/redirect-suffix'
import NotFound from '@/accounts/views/NotFound.vue'
import { controlOrigin } from './services/links'

Vue.use(VueRouter)

const routes: RouteConfig[] = [
  // After POST /logout the console sends the browser to `/` (its safe default); land on sign-in, not NotFound.
  { path: '/', redirect: '/signin' },
  { path: '/signin', name: 'SignIn', component: () => import('./views/SignIn.vue') },
  // TODO(E02-T26): Register SignInFinish here when /signin/finish can complete provider sign-in.
  { path: '/signup', name: 'SignUp', component: NotFound },
  { path: '/signup/verify', name: 'SignUpVerify', component: NotFound },
  { path: '/welcome', name: 'Welcome', component: NotFound },
  { path: '/link', name: 'Link', component: NotFound },
  { path: '/link/cancelled', name: 'LinkCancelled', component: NotFound },
  { path: '/legal/:doc', name: 'LegalPage', component: NotFound },
  {
    path: '/sign-in',
    redirect: to => ({ path: '/signin', query: to.query, hash: to.hash })
  },
  {
    path: '/account/appearance',
    name: 'AccountAppearanceRedirect',
    beforeEnter (to, _from, next) {
      // Appearance lives in Control: keep any query and hash, and use this host's Control, not always production.
      window.location.replace(`${controlOrigin()}/account/appearance${carriedQueryAndHash(to)}`)
      next(false)
    }
  },
  {
    path: '/account',
    component: () => import('./views/account/AccountShell.vue'),
    children: [
      { path: '', name: 'AccountOverview', component: () => import('./views/account/AccountOverviewPage.vue') },
      { path: 'profile', name: 'AccountProfile', component: () => import('./views/account/AccountProfilePage.vue') },
      { path: 'security', name: 'AccountSecurity', component: () => import('./views/account/AccountSecurityPage.vue') },
      { path: 'sessions', name: 'AccountSessions', component: () => import('./views/account/AccountSessionsPage.vue') },
      { path: 'devices', redirect: '/account/sessions' },
      { path: 'apps', name: 'AccountApps', component: () => import('./views/account/AccountAppsPage.vue') },
      { path: 'printers', name: 'AccountPrinters', component: () => import('./views/account/AccountPrintersPage.vue') },
      { path: 'privacy', name: 'AccountPrivacy', component: () => import('./views/account/AccountPrivacyPage.vue') },
      { path: 'data', redirect: '/account/privacy' },
      { path: 'delete', redirect: '/account/privacy#delete' },
      { path: 'notifications', name: 'AccountNotifications', component: () => import('./views/account/AccountNotificationsPage.vue') }
    ]
  },
  { path: '/confirm', name: 'Confirm', component: NotFound },
  { path: '/staff-only', name: 'StaffOnly', component: NotFound },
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
