import Vue from 'vue'
import VueRouter, { type RouteConfig } from 'vue-router'
import NotFound from '@/accounts/views/NotFound.vue'

Vue.use(VueRouter)

// SPEC 4.2 route table: placeholder paths resolve to NotFound until later E02/E03/E04 tickets fill them.
const routes: RouteConfig[] = [
  { path: '/signin', name: 'SignIn', component: () => import('./views/SignIn.vue') },
  // TODO(E02-T26): Register SignInFinish here when /signin/finish can complete provider sign-in.
  { path: '/signup', name: 'SignUp', component: NotFound },
  { path: '/signup/verify', name: 'SignUpVerify', component: NotFound },
  { path: '/welcome', name: 'Welcome', component: NotFound },
  { path: '/link', name: 'Link', component: NotFound },
  { path: '/link/cancelled', name: 'LinkCancelled', component: NotFound },
  { path: '/legal/:doc', name: 'LegalPage', component: () => import('./views/legal/LegalPage.vue') },
  {
    path: '/sign-in',
    redirect: to => ({ path: '/signin', query: to.query, hash: to.hash })
  },
  { path: '/account', name: 'Account', component: NotFound },
  { path: '/account/*', name: 'AccountSub', component: NotFound },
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
