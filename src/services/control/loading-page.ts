import Vue, { nextTick, ref, shallowRef, watch, watchPostEffect } from 'vue'
import { WAIT_SAYS_MS } from '@/services/connection/view'

/**
 * Whether a loading page stands instead of the printer's page (KAN-15082): the top bar then has no emergency stop. Jack,
 * 30 December 2026: "we don't need an emergency stop button on the loading page."
 *
 * The loading screens say so themselves (PrinterOpening.vue, ConnectingScreen.vue), for as long as they stand. Counted
 * by who says it, so that one screen taking over from another cannot clear what the new one has said.
 *
 * KAN-15084: one clock per open, from the first loading screen for a printer. WAIT_SAYS_MS later the stop is back in the
 * bar and the loading screens say their words, whichever of them stands by then. Another printer starts a new clock; the
 * printer's page (or any other page) standing ends it.
 */
export const loadingPage = Vue.observable({ count: 0, pageStands: false, waitedOut: false })
const keepStop = ref(false)

/**
 * Whether the top bar treats this moment as a loading page. Once the printer's page itself stands (App.vue says so), a
 * count left over by a screen that never cleared what it said cannot take the stop away from that page.
 */
export function onLoadingPage (): boolean {
  return !keepStop.value && waiting()
}

function waiting (): boolean {
  return clock.value !== null && loadingPage.count > 0 && !loadingPage.pageStands && !loadingPage.waitedOut
}

/**
 * A change of connection can put a loading screen back over an open printer. Keep its stop across those changes,
 * including a retry after the stop stood on a message. Whether it stood is looked at once everything is drawn: the app's
 * screens sit in the frame's slot and are drawn after the app's own late effects, so until then no screen has said that it
 * loads, and every open would count as a page that stood.
 */
export function watchPrinterVisit (printer: () => string[] | null, stopping: () => boolean, fromSetup: string | null) {
  const visit = new Set(fromSetup ? [fromSetup] : [])
  keepStop.value = !!fromSetup
  let last = 0
  return watchPostEffect(() => {
    const names = printer()
    const look = ++last
    if (!names) return
    if (!names.some(name => visit.has(name))) {
      visit.clear()
      keepStop.value = false
    }
    for (const name of names) visit.add(name)
    const stood = () => names.length > 0 && (!waiting() || stopping())
    // Read here too, so that a change of either looks again.
    if (stood()) nextTick(() => { if (look === last && stood()) keepStop.value = true })
  })
}

/** The bar must see the page as soon as it stands, even before the loading screen is destroyed. */
export function watchPageStands (pageStands: () => boolean) {
  return watch(pageStands, stands => { loadingPage.pageStands = stands }, { immediate: true, flush: 'sync' })
}

// The page stands: the open is over. Not `sync`: a page that stands for no more than a step of a change restarts nothing.
new Vue().$watch(() => loadingPage.pageStands, stands => { if (stands) forgetLoadingClock() })

const showing = new Set<object>()

/** `printer`: every name the screen has for its printer (its id, its page's slug); one in common is the same printer. */
export function setLoadingPage (screen: object, loading: boolean, printer: Array<string | null | undefined> = []): void {
  if (loading) {
    joinClock(printer)
    showing.add(screen)
  } else showing.delete(screen)
  loadingPage.count = showing.size
}

const clockOf = new Set<string>()
const clock = shallowRef<ReturnType<typeof setTimeout> | null>(null)

function joinClock (printer: Array<string | null | undefined>) {
  const names = printer.map(name => (name ?? '').toLowerCase())
    .filter(Boolean)
  // An id learned, or a slug changed, part way through an open: the other name still says which printer it is.
  if (clock.value === null || (names.length && !names.some(name => clockOf.has(name)))) {
    forgetLoadingClock()
    clock.value = setTimeout(() => { loadingPage.waitedOut = true }, WAIT_SAYS_MS)
  }
  for (const name of names) clockOf.add(name)
}

/** Whether the clock that has run out is this printer's: a screen that is not loading joins none, and takes no other's. */
export function waitedFor (printer: Array<string | null | undefined>): boolean {
  return loadingPage.waitedOut && printer.some(name => !!name && clockOf.has(name.toLowerCase()))
}

export function forgetLoadingClock (): void {
  if (clock.value !== null) clearTimeout(clock.value)
  clock.value = null
  clockOf.clear()
  loadingPage.waitedOut = false
}
