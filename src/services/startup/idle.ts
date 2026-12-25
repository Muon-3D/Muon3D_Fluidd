/**
 * Work for after the first useful frame (KAN-525): prefetching the printer
 * pages' chunks must not race the first paint. A rAF is no proof a frame
 * was presented, so the gate is the loader actually leaving the DOM —
 * removeLoader only runs once the app is up.
 */

import type VueRouter from 'vue-router'
import { isHostedControl } from '@/services/panel-keyboard'
import { isPrinterSlug } from '@/services/printer-pages/slug'
import { serviceWorkerAllowed } from '@/util/service-worker-policy'
import { loaderGone } from './loader'

const idle = (fn: () => void): void => {
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback
  if (ric) ric(fn, { timeout: 3000 })
  else setTimeout(fn, 200)
}

/** Resolves after the loader is gone and two frames have run. */
export function appPainted (): Promise<void> {
  return loaderGone.then(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}

/** Runs fn once the app has painted, in idle time where the browser offers it. */
export function afterFirstPaint (fn: () => void): void {
  appPainted().then(() => idle(fn))
}

/** Pages that mount without the app (/setup, /sign-in) get nothing ahead. */
export const NO_PREFETCH_PATHS = /^\/(?:setup|sign-in)(?:\/|$)/

/** The person asked the browser to spare data, or the connection is far too slow to fetch what may never be opened. */
export function sparingData (): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean, effectiveType?: string } }).connection
  return !!connection && (connection.saveData === true || /^(?:slow-)?2g$/.test(connection.effectiveType ?? ''))
}

type Load = () => Promise<unknown>

const Overview: Load = () => import('@/views/Overview.vue')

/**
 * The page this address opens, fetched while the app starts rather than after it (a build even names its files in the
 * page, vite.config.startup.ts). Only that one: whatever else comes along holds it up.
 */
export function fetchFirstPage ({ pathname, hostname }: Pick<Location, 'pathname' | 'hostname'> = window.location): void {
  const pages: Load[] = []
  if (pathname === '/') {
    pages.push(() => import('@/views/Printers.vue'))
    // At a printer's own address the root becomes that printer's page.
    if (!isHostedControl(hostname)) pages.push(Overview)
  } else if (isPrinterSlug(pathname.replace(/^\/|\/$/g, ''))) pages.push(Overview)
  for (const load of pages) load().catch(() => {})
}

/** How long nothing may have been fetched for the page to stand still, and the longest that is waited for. */
const STILL_MS = 1000
const STILL_AT_MOST_MS = 10000

/** Resolves once the page stands still: painted, nothing fetched for a second, and the browser idle. */
export function pageStill (): Promise<void> {
  return appPainted().then(() => new Promise<void>(resolve => {
    let quiet = 0
    let observer: PerformanceObserver | null = null
    const end = () => {
      window.clearTimeout(quiet)
      window.clearTimeout(most)
      observer?.disconnect()
      idle(resolve)
    }
    const most = window.setTimeout(end, STILL_AT_MOST_MS)
    const again = () => {
      window.clearTimeout(quiet)
      quiet = window.setTimeout(end, STILL_MS)
    }
    try {
      observer = new PerformanceObserver(again)
      observer.observe({ type: 'resource' })
    } catch { /* an older browser: a second after the first picture */ }
    again()
  }))
}

/**
 * The printer pages, fetched ahead once the page stands still, one after the other so that a press never waits behind
 * them (KAN-13770: all seven used to go out with the first page, a quarter of everything it sent). Slice, Camera,
 * GcodePreview and Configure are too heavy to fetch for a page the person may never open.
 *
 * On the hosted Control only the page every printer opens on: the service worker fetches the rest for offline use
 * anyway. The copy a printer serves has no worker, so it fetches them here.
 */
export async function prefetchRoutes (): Promise<void> {
  if (NO_PREFETCH_PATHS.test(window.location.pathname) || sparingData()) return
  const pages: Load[] = [Overview]
  if (!serviceWorkerAllowed()) {
    pages.push(
      () => import('@/views/Jobs.vue'),
      () => import('@/views/Control.vue'),
      () => import('@/views/Console.vue'),
      () => import('@/views/Settings.vue'),
      () => import('@/views/Maintenance.vue'),
      () => import('@/views/Tune.vue')
    )
  }
  await pageStill()
  for (const load of pages) {
    await load().catch(() => {})
    await new Promise<void>(resolve => idle(resolve))
  }
}

/**
 * A page is fetched the moment the person points at a link to it, or tabs to it: by the press it is there.
 * One listener for the whole app, so every menu, tab and link has it.
 */
export function fetchOnPointing (router: Pick<VueRouter, 'resolve'>, doc: Document = document): void {
  const asked = new Set<unknown>()
  const look = (event: Event) => {
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!link || link.origin !== window.location.origin || link.target === '_blank' || sparingData()) return
    for (const record of router.resolve(link.pathname).route.matched) {
      // vue-router puts the component in place of its loader once that has run; a component has a `cid`.
      const load = record.components?.default as unknown as (Load & { cid?: number }) | undefined
      if (typeof load !== 'function' || load.cid !== undefined || asked.has(load)) continue
      asked.add(load)
      Promise.resolve(load()).catch(() => { asked.delete(load) })
    }
  }
  for (const type of ['pointerover', 'touchstart', 'focusin']) doc.addEventListener(type, look, { passive: true })
}
