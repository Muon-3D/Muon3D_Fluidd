import Vue from 'vue'

/** The non-critical toolhead MCU can take a second longer than Klipper. */
export const reconnectGrace = Vue.observable({ active: false })
let timer: ReturnType<typeof setTimeout> | undefined

export function toolheadGrace (active: boolean) {
  clearTimeout(timer)
  reconnectGrace.active = active
  if (active) timer = setTimeout(() => { reconnectGrace.active = false }, 5000)
}
