import Vue from 'vue'

// A local open loads the configuration and asks for a token before the socket starts connecting.
export const beingOpened = Vue.observable({
  load: 0,
  token: 'idle' as 'idle' | 'pending' | 'refused'
})

export function loadOver (open: number): void {
  if (beingOpened.load === open) beingOpened.load = 0
}
