/**
 * The automatic crash reports switch (E07 SPEC 5.1.5). A browser setting, `muon3d.reports.auto`; signed in, the
 * value is also mirrored to the account's `auto_reports` preference (the key E04's account page uses), best effort.
 * The browser's value wins in this browser.
 */
import { accountRequest } from '@/services/account/client'
import { reportContext, type ReportContext } from './env'
import { currentAccount } from '@/services/muon-cloud/account-events'

export const AUTO_REPORTS_KEY = 'muon3d.reports.auto'

/**
 * What a browser that has never chosen gets, by the connected printer's channel and image: true only for beta, dev or
 * an admin image. Unknown or missing is a stable customer: false. Pure when given the context.
 */
export function autoReportsDefault (context: ReportContext = reportContext()): boolean {
  // KAN-9281 Q5: on for beta/test/dev/admin, off on stable
  return context.channel === 'beta' || context.channel === 'test' || context.channel === 'dev' || context.admin === true
}

/** The person's own choice in this browser, or null when they have made none. */
export function storedAutoReports (): boolean | null {
  try {
    const stored = localStorage.getItem(AUTO_REPORTS_KEY)
    if (stored === 'on') return true
    if (stored === 'off') return false
  } catch { /* a failed read means no choice */ }
  return null
}

/** A stored choice wins; otherwise the default for the connected printer. */
export function autoReportsOn (): boolean {
  return storedAutoReports() ?? autoReportsDefault()
}

export function setAutoReports (on: boolean): void {
  try {
    localStorage.setItem(AUTO_REPORTS_KEY, on ? 'on' : 'off')
  } catch { /* private window: it lasts until the tab closes */ }
  if (!currentAccount().signedIn) return
  accountRequest('PUT', '/v1/me/preferences', { auto_reports: on }).catch(() => { /* the browser value is the one that counts here */ })
}
