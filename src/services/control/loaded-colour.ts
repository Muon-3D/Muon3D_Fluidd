import Vue from 'vue'

/**
 * The colour just picked on a [save_variables] printer, held until Klipper
 * reports the updated save_variables back, the connection or printer changes,
 * or the write fails. Keeps the swatch selection responsive while
 * SAVE_VARIABLE is in flight or held in the socket status cache, while
 * confirmed Moonraker status stays truth (docs/loaded-filament.md).
 */
export const pendingLoadedColour = Vue.observable<{
  printer: object | null
  target: string
  colour: string | null
  baseline: string | null
}>({
  printer: null,
  target: '',
  colour: null,
  baseline: null
})

export function setPendingLoadedColour (
  printer: object,
  target: string,
  colour: string,
  baseline: string | null
) {
  pendingLoadedColour.printer = printer
  pendingLoadedColour.target = target
  pendingLoadedColour.colour = colour
  pendingLoadedColour.baseline = baseline
}

export function clearPendingLoadedColour () {
  pendingLoadedColour.printer = null
  pendingLoadedColour.target = ''
  pendingLoadedColour.colour = null
  pendingLoadedColour.baseline = null
}
