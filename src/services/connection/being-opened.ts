import Vue from 'vue'

/**
 * An open of a printer that has no socket yet (KAN-15082): the printer is loaded first (muon-cloud/activate.ts), then its
 * one-shot token is asked for (plugins/socketClient.ts). It is being connected to all that time. Without this the page
 * said "Can't reach" for those moments, and the emergency stop that stood beside those words stayed over the whole loading
 * page. Only an open counts: a retry comes after a failure, whose words stand meanwhile.
 */
export const beingOpened = Vue.observable({
  /** Which open is loading its printer, by its number; 0 for none. An open that a later one replaced ends nothing. */
  load: 0,
  token: false
})

export function isBeingOpened (): boolean {
  return beingOpened.load !== 0 || beingOpened.token
}

/** This open has loaded its printer, failed, or was given up on. */
export function loadOver (open: number): void {
  if (beingOpened.load === open) beingOpened.load = 0
}
