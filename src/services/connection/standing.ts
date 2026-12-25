import Vue from 'vue'

/**
 * Whether the printer's page stands with a reason or a question instead of being on its way (PrinterOpening.vue says so).
 *
 * KAN-13413, 24 Dec 2026: the page said "Maple isn't connected. Press Try again", and over it the header said "Connecting…"
 * beside a grey bar for a name: nothing was connecting, and the page knew the name.
 */
export const openingStands = Vue.observable({ now: false })
