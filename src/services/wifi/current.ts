import Vue from 'vue'

/**
 * The network the printer is on (KAN-9221), shared by the rail's bottom line
 * and anything else that needs the current SSID. One light poll (the hotspot
 * poll's shape), fed also by the Wi-Fi card's scan, which already knows the
 * network in use: nobody adds a second ask of the printer for the same fact.
 *
 * `known` is false until the printer has answered (or over a remote route,
 * where guessing would be worse than showing nothing). `ssid` is '' when the
 * printer answered and is on no network.
 */
export const wifiCurrentState = Vue.observable({ ssid: '', known: false })

/** When the last answer came in, from the Wi-Fi card's scan or the poll. */
let answeredAt = 0

/** How long ago the last answer came in, in ms; Infinity when none has. */
export function wifiCurrentAge (now: number = Date.now()): number {
  return answeredAt ? now - answeredAt : Infinity
}

export interface RailWifiLine {
  icon: 'wifi' | 'wifiOff';
  text: string;
}

/** What the rail's bottom line shows under the route: the SSID, or nothing when it is not known. */
export function railWifiLine (remote: boolean, state: { ssid: string, known: boolean } = wifiCurrentState): RailWifiLine | null {
  if (remote || !state.known) return null
  const ssid = state.ssid.trim()
  return ssid ? { icon: 'wifi', text: ssid } : { icon: 'wifiOff', text: 'Not connected to Wi-Fi' }
}

/** Record an answer: the Wi-Fi card's scan (its in-use network) or the current-network poll. */
export function setWifiCurrent (ssid: string): void {
  wifiCurrentState.ssid = ssid.trim()
  wifiCurrentState.known = true
  answeredAt = Date.now()
}

/** Forget the last answer (printer or route changed, or no answer): the rail shows nothing rather than a stale SSID. */
export function forgetWifiCurrent (): void {
  wifiCurrentState.ssid = ''
  wifiCurrentState.known = false
  answeredAt = 0
}
