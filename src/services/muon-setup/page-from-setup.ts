const KEY = 'muon.setup.opening'
// main.ts can replace / with the printer's slug before App mounts.
const entry = typeof window === 'undefined' ? '' : window.location.href

export function leaveSetup (page: string, go: () => void) {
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
