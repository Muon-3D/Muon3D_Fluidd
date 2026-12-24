/** Points at the header's stop for a moment, when a press elsewhere could not stop anything (KAN-13515). */
import Vue from 'vue'

export const STOP_HIGHLIGHT_MS = 2500

export const stopHighlight = Vue.observable({ on: false })

let timer = 0

export function highlightStop () {
  stopHighlight.on = true
  clearTimeout(timer)
  timer = window.setTimeout(() => { stopHighlight.on = false }, STOP_HIGHLIGHT_MS)
}
