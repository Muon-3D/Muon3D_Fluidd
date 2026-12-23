import consola from 'consola'
import store from '@/store'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { useAuxApi } from '@/aux_api/useAuxApi'
import { interfaceIp } from '@/services/system/model'
import { forgetWifiCurrent, setWifiCurrent, wifiCurrentAge, wifiCurrentState } from './current'

/**
 * The rail's source for the current network (KAN-9221). The Wi-Fi card's own
 * 5 s scan already reports the network in use and feeds the same state, so
 * this loop never asks while that answer is fresh: with the card on screen
 * there is one poller (the card's), and this one only covers the pages that
 * have no Wi-Fi card. It asks `GET /wifi/current` about every 10 s, pauses
 * while the page is hidden, and runs only on the printer's own network and
 * not while network protection would refuse it. Over a remote route the SSID
 * stays unknown and the rail shows nothing. Several callers share one loop.
 */
export const WIFI_CURRENT_POLL_MS = 10_000

/**
 * How long a start or a change of printer, connection or protection waits before the first ask. A page that is
 * still loading, or a socket that is reconnecting, makes several of those in a row; one ask after they settle is
 * enough, and the page's own start-up traffic is not joined by another request (the e2e page guards wait for the
 * network to go idle).
 */
export const WIFI_CURRENT_SETTLE_MS = 2_000

/**
 * A request that has not answered by now is dropped, so one stuck request can neither hold the poll's slot open for
 * good nor keep the page's network from going idle.
 */
export const WIFI_CURRENT_TIMEOUT_MS = 8_000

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

/** Network protection refuses this browser's Aux calls (SEC-8): asking would only be refused every 10 s. */
const locked = () => store.getters['protection/isLocked'] === true

function clearTimer () {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

/** Fetch once. Resolves when the shared state is updated. Exported for tests. */
export async function pollWifiCurrentOnce (): Promise<void> {
  if (!connected() || remote() || locked()) {
    forgetWifiCurrent()
    return
  }
  // The Wi-Fi card's scan answered a moment ago: one poller, not two.
  if (inFlight || wifiCurrentAge() < WIFI_CURRENT_POLL_MS) return
  // The printer search holds Chromium's connections for tens of seconds (KAN-2724); a request sent into it can hang
  // until the page is left, and a page whose network never goes idle fails the e2e page guards. Once the network is
  // known, ask again after the search; the first answer is never held back.
  if (discoveryState.scanning && wifiCurrentState.known) return
  inFlight = true
  const gen = generation
  try {
    // `update=false`: read what the printer knows, no rescan; it also tells this light poll from a join's own probe.
    const response = await useAuxApi().wifi.wifiCurrentWifiCurrentGet(false, { timeout: WIFI_CURRENT_TIMEOUT_MS })
    if (gen !== generation) return
    const data = response.data as { ssid?: string | null } | string | null
    const ssid = typeof data === 'string' ? data : data?.ssid ?? ''
    // The printer can leave its network's name out. With a Wi-Fi address it is not "not connected": say nothing (KAN-12957).
    if (!ssid && interfaceIp(store.getters['server/getSystemInfo']?.network, ['wlan', 'wl'])) forgetWifiCurrent()
    else setWifiCurrent(ssid)
  } catch (e) {
    if (gen !== generation) return
    forgetWifiCurrent()
    consola.debug('[wifi] current poll failed', e)
  } finally {
    if (gen === generation) inFlight = false
  }
}

/** Ask once the line has been quiet for a moment, then carry on at the normal pace. */
function settleThenPoll () {
  clearTimer()
  if (users === 0 || !visible() || !connected() || remote() || locked()) return
  timer = setTimeout(async () => {
    timer = null
    await pollWifiCurrentOnce()
    schedule()
  }, WIFI_CURRENT_SETTLE_MS)
}

function schedule () {
  clearTimer()
  if (users === 0 || !visible() || !connected() || remote() || locked()) return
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
  settleThenPoll()
}

/** Start polling; returns the stop function. Several callers share one poll. */
export function startWifiCurrentPoll (): () => void {
  users++
  if (users === 1) {
    document.addEventListener('visibilitychange', onVisibility)
    unwatch = store.watch(() => `${connected()}|${printerKey()}|${locked()}`, onLineChanged)
    settleThenPoll()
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
