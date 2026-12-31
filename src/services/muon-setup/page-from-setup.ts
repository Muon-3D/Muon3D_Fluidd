const KEY = 'muon.setup.opening'
const MAX_AGE = 3 * 60_000

// On a printer's own address main.ts can replace / with the printer's slug before App mounts.
const entry = typeof window === 'undefined' ? '' : window.location.href

/** Only the next load of this tab, at the address chosen by set-up. */
export function leaveSetup (page: string, go: () => void) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ page, at: Date.now() }))
  } catch { /* The page can still open without storage. */ }
  try {
    go()
  } catch (error) {
    takeSetupPage()
    throw error
  }
}

/** The printer named by the destination: its own origin, or its slug on the shared origin. */
export function takeSetupPage (href = entry): string | null {
  try {
    const mark = sessionStorage.getItem(KEY)
    if (mark === null) return null
    sessionStorage.removeItem(KEY)
    const { page, at } = JSON.parse(mark)
    const age = Date.now() - at
    if (page !== href || !Number.isFinite(at) || age < 0 || age > MAX_AGE) return null
    const front = new URL(import.meta.env.BASE_URL || '/', page)
    return page === front.href ? front.origin : page.slice(front.href.length)
  } catch {
    return null
  }
}
