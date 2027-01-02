import type VueRouter from 'vue-router'

const KEY = 'muon.setup.opening'
// main.ts can replace / with the printer's slug before App mounts.
const entry = typeof window === 'undefined' ? '' : window.location.href

let pending: { page: string } | null = null

export const routedFromSetup = (slug: string) => pending?.page === `/${slug}`

export function leaveSetup (page: string, go: () => void): void
export function leaveSetup (page: string, go: VueRouter, method?: 'push' | 'replace'): Promise<unknown>
export function leaveSetup (page: string, go: VueRouter | (() => void), method: 'push' | 'replace' = 'push'): void | Promise<unknown> {
  if (typeof go !== 'function') {
    const visit = { page }
    pending = visit
    return go[method](page).finally(() => {
      if (pending === visit) pending = null
    })
  }
  try {
    sessionStorage.setItem(KEY, page)
  } catch { /* Navigation still works without storage. */ }
  try {
    go()
  } catch (error) {
    takeSetupPage()
    throw error
  }
}

export function takeSetupPage (): boolean {
  try {
    const page = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    if (page === entry) return true
  } catch { /* A normal link also has a referrer. */ }
  const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  if (navigation?.type !== 'navigate' || !document.referrer) return false
  const front = new URL(import.meta.env.BASE_URL || '/', entry).href
  return document.referrer.startsWith(front) && /^(setup|printers\/new\/[^/?#]+)([/?#]|$)/.test(document.referrer.slice(front.length))
}
