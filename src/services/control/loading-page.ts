import Vue from 'vue'

/**
 * Whether a loading page stands instead of the printer's page (KAN-15082): the top bar then has no emergency stop. Jack,
 * 30 December 2026: "we don't need an emergency stop button on the loading page."
 *
 * The loading screens say so themselves (PrinterOpening.vue, ConnectingScreen.vue), for as long as they stand. Counted
 * by who says it, so that one screen taking over from another cannot clear what the new one has said.
 */
export const loadingPage = Vue.observable({ count: 0, pageStands: false })

/**
 * Whether the top bar treats this moment as a loading page. Once the printer's page itself stands (App.vue says so), a
 * count left over by a screen that never cleared what it said cannot take the stop away from that page.
 */
export function onLoadingPage (): boolean {
  return loadingPage.count > 0 && !loadingPage.pageStands
}

const showing = new Set<object>()

export function setLoadingPage (screen: object, loading: boolean): void {
  if (loading) showing.add(screen)
  else showing.delete(screen)
  loadingPage.count = showing.size
}
