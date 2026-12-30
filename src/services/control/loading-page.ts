import Vue from 'vue'

/**
 * Whether a loading page stands instead of the printer's page (KAN-15082): the top bar then has no emergency stop. Jack,
 * 30 December 2026: "we don't need an emergency stop button on the loading page."
 *
 * The loading screens say so themselves (PrinterOpening.vue, ConnectingScreen.vue), for as long as they stand. Counted
 * by who says it, so that one screen taking over from another cannot clear what the new one has said.
 */
export const loadingPage = Vue.observable({ count: 0 })

const showing = new Set<object>()

export function setLoadingPage (screen: object, loading: boolean): void {
  if (loading) showing.add(screen)
  else showing.delete(screen)
  loadingPage.count = showing.size
}
