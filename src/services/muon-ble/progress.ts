import Vue from 'vue'

/** The radio connection being made right now, for the page to say so: `attempt` counts from 1. */
export const bluetoothProgress = Vue.observable({ name: null as string | null, attempt: 0 })

/** "Connecting to Maple over Bluetooth…", and that it goes on where the first try did not hold. Null: nothing is being made. */
export function bluetoothProgressText (p: { name: string | null, attempt: number } = bluetoothProgress): string | null {
  if (!p.attempt) return null
  const who = p.name ?? 'the printer'
  return p.attempt === 1 ? `Connecting to ${who} over Bluetooth…` : `Still connecting to ${who} over Bluetooth (try ${p.attempt})…`
}
