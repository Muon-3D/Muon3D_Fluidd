import Vue from 'vue'

/**
 * The connection being made right now, for the page to say so. `attempt`: which try of the radio connection, from 1, and 0
 * once that is up. `before`: how often the opening has started again from the radio (opening.ts).
 */
export const bluetoothProgress = Vue.observable({ name: null as string | null, attempt: 0, before: 0 })

/** "Connecting to Maple over Bluetooth…", and that it goes on where the first try did not hold. Null: nothing to say of it. */
export function bluetoothProgressText (fallback = 'the printer', p: { name: string | null, attempt: number, before: number } = bluetoothProgress): string | null {
  if (!p.attempt && !p.before) return null
  const who = p.name ?? fallback
  const nth = p.before + Math.max(1, p.attempt)
  return nth === 1 ? `Connecting to ${who} over Bluetooth…` : `Still connecting to ${who} over Bluetooth (try ${nth})…`
}
