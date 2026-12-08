import consola from 'consola'
import store from '@/store'
import { cloudState } from '@/services/muon-cloud/state'
import { useAuxApi } from '@/aux_api/useAuxApi'
import { forgetWifiCurrent, setWifiCurrent } from './current'

/**
 * One light poll of `GET /wifi/current` (KAN-9221): the same client the Wi-Fi
 * card uses, asked about every 10 s, paused while the page is hidden, and
 * only on the printer's own network. Over a remote route the SSID stays
 * unknown and the rail shows nothing. Anything that shows the SSID starts it
 * and stops it when it goes; several callers share one poll.
 */
export const WIFI_CURRENT_POLL_MS = 10_000

let users = 0
let timer: ReturnType<typeof setTimeout> | null = null
let inFlight = false
let generation = 0
let unwatch: (() => void) | null = null

const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
const connected = () => store.getters['socket/getConnectionState'] === true
const printerKey = () => `${store.state.config?.apiUrl ?? ''}|${cloudState.activePrinterId ?? ''}`

/** A remote route (Muon3D or Bluetooth) does not ask: its SSID would be a guess (KAN-9221). */
const remote = () => !!cloudState.activePrinterId

function clearTimer () {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

/** Fetch once. Resolves when the shared state is updated. Exported for tests. */
export async function pollWifiCurrentOnce (): Promise<void> {
  if (!connected() || remote()) {
    forgetWifiCurrent()
    return
  }
  if (inFlight) return
  inFlight = true
  const gen = generation
  try {
    const response = await useAuxApi().wifi.wifiCurrentWifiCurrentGet()
    if (gen !== generation) return
    const data = response.data as { ssid?: string | null } | string | null
    setWifiCurrent(typeof data === 'string' ? data : data?.ssid ?? '')
  } catch (e) {
    if (gen !== generation) return
    forgetWifiCurrent()
    consola.debug('[wifi] current poll failed', e)
  } finally {
    if (gen === generation) inFlight = false
  }
}

function schedule () {
  clearTimer()
  if (users === 0 || !visible() || !connected() || remote()) return
  timer = setTimeout(async () => {
    timer = null
    await pollWifiCurrentOnce()
    schedule()
  }, WIFI_CURRENT_POLL_MS)
}

function onVisibility () {
  if (users === 0) return
  if (!visible()) {
    clearTimer()
    return
  }
  pollWifiCurrentOnce().then(schedule)
}

/** The printer switched or the connection came or went: drop the old answer, then ask again at once. */
function onLineChanged () {
  generation++
  inFlight = false
  clearTimer()
  forgetWifiCurrent()
  if (users === 0 || !visible() || !connected() || remote()) return
  pollWifiCurrentOnce().then(schedule)
}

/** Start polling; returns the stop function. Several callers share one poll. */
export function startWifiCurrentPoll (): () => void {
  users++
  if (users === 1) {
    document.addEventListener('visibilitychange', onVisibility)
    unwatch = store.watch(() => `${connected()}|${printerKey()}`, onLineChanged)
    if (visible()) pollWifiCurrentOnce().then(schedule)
  }
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    users--
    if (users === 0) {
      document.removeEventListener('visibilitychange', onVisibility)
      if (unwatch) unwatch()
      unwatch = null
      clearTimer()
    }
  }
}
