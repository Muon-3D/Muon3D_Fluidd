import type VueRouter from 'vue-router'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug } from '@/services/printer-pages'
import { askOnSystemPage, type RestartRowId } from './restart'

/** Opens the System page with that row's question: the one place that takes the yes (KAN-15200). */
export function leadToSystem (router: VueRouter, row: RestartRowId) {
  askOnSystemPage(row, activeSlug())
  router.push(scopedPath('/system', activeSlug())).catch(() => {})
}
