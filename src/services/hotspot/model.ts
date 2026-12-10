import Vue from 'vue'
import { HOTSPOT_ADDRESS, isHotspotOrigin } from '@/aux_api/useHotspotCheck'

/**
 * Who is on the printer's own hotspot (KAN-4297). The printer's
 * `GET /server/aux/wifi/ap/stations` (muon.aux-api v2) answers `up`, `count`
 * and `auto_off_at`. A later printer build adds, as optional fields,
 * `requester_on_ap` and `clients`; both are read only when they are there.
 */
export interface HotspotClient {
  name: string | null
  ip: string | null
  /** Already masked by the printer (aa:bb:cc:••:••:ef). */
  mac: string
  connectedSeconds: number | null
  signalDbm: number | null
  /** This browser. */
  you: boolean
}

export interface HotspotStations {
  up: boolean
  count: number
  autoOffAt: number | null
  /** Absent on a printer that predates the field. */
  requesterOnAp: boolean | null
  /** Absent on a printer that predates the field: show the count only. */
  clients: HotspotClient[] | null
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null
const str = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v : null

/** The printer's answer, or null when it is not one (so nothing is shown). */
export function normalizeStations (data: unknown): HotspotStations | null {
  if (!isRecord(data) || typeof data.up !== 'boolean') return null
  const clients = Array.isArray(data.clients)
    ? data.clients.filter(isRecord).map(c => ({
      name: str(c.name),
      ip: str(c.ip),
      mac: typeof c.mac === 'string' ? c.mac : '',
      connectedSeconds: num(c.connected_s),
      signalDbm: num(c.signal_dbm),
      you: c.you === true
    }))
    : null
  const count = num(data.count)
  return {
    up: data.up,
    count: count !== null ? Math.max(0, Math.round(count)) : clients?.length ?? 0,
    autoOffAt: num(data.auto_off_at),
    requesterOnAp: typeof data.requester_on_ap === 'boolean' ? data.requester_on_ap : null,
    clients
  }
}

/** The latest answer for the printer Control is on; null when there is none or the printer has no such route. */
export const hotspotState = Vue.observable({ stations: null as HotspotStations | null })

/** The number the bottom-left item shows, or null to hide it (down, unknown, or the printer has no route). */
export function hotspotDeviceCount (stations: HotspotStations | null = hotspotState.stations): number | null {
  return stations?.up ? stations.count : null
}

export function hotspotCountTitle (count: number): string {
  return `${count} ${count === 1 ? 'device' : 'devices'} on the printer's hotspot`
}

/**
 * How a browser that reaches the printer directly (not through Muon3D) says
 * so: "Through hotspot" when the printer says this request came from its
 * hotspot, or, from a printer that doesn't say, when the page is served from
 * the hotspot's own address. Otherwise it is "Connected locally" (Jack's spec, KAN-5978): the label of a printer
 * Control IS connected to directly. "On this network" is for one only detected there, not connected.
 */
export function networkRouteLabel (
  requesterOnAp: boolean | null | undefined = hotspotState.stations?.requesterOnAp,
  hostname?: string
): 'Through hotspot' | 'Connected locally' {
  const onAp = typeof requesterOnAp === 'boolean' ? requesterOnAp : isHotspotOrigin(hostname)
  return onAp ? 'Through hotspot' : 'Connected locally'
}

/**
 * The route icon for a browser that reaches the printer directly: the Wi-Fi
 * glyph only when it came through the printer's own hotspot, the LAN glyph
 * for every other local connection (KAN-9221).
 */
export function networkRouteIcon (
  requesterOnAp: boolean | null | undefined = hotspotState.stations?.requesterOnAp,
  hostname?: string
): 'wifi' | 'lan' {
  return networkRouteLabel(requesterOnAp, hostname) === 'Through hotspot' ? 'wifi' : 'lan'
}

/** Escape one WIFI: QR field: the format reserves `\ ; , : "` (KAN-9222). */
export function escapeWifiQrField (value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/:/g, '\\:').replace(/"/g, '\\"')
}

/**
 * The WIFI: join string for a hotspot, or '' when there is nothing honest to
 * encode: an open hotspot needs no key; a secured one only when its key is
 * known (KAN-9222).
 */
export function hotspotQrValue (ssid: string, password: string | null | undefined, securityEnabled: boolean | null | undefined): string {
  const S = escapeWifiQrField(ssid)
  if (securityEnabled === false) return `WIFI:S:${S};T:nopass;H:false;;`
  if (!password) return ''
  return `WIFI:T:WPA;S:${S};P:${escapeWifiQrField(password)};;`
}

/**
 * The route label for one printer card. Only the printer Control is on directly (`active === 'local'`) can have been
 * reached through its own hotspot, and is "Connected locally" otherwise; every other local card, saved or found, is only
 * detected: "On this network". With no answer
 * from the printer, the hotspot address counts only when it is that printer's own address (or the card has none).
 */
export function entryRouteLabel (
  active: 'cloud' | 'local' | null | undefined,
  host: string | null | undefined,
  requesterOnAp: boolean | null | undefined = hotspotState.stations?.requesterOnAp,
  pageHostname?: string
): 'Through hotspot' | 'Connected locally' | 'On this network' {
  if (active !== 'local') return 'On this network'
  if (typeof requesterOnAp === 'boolean') return networkRouteLabel(requesterOnAp)
  const hostName = host ? host.replace(/:\d+$/, '') : null
  const own = !hostName || hostName === HOTSPOT_ADDRESS
  return own ? networkRouteLabel(null, pageHostname) : 'Connected locally'
}

/** "12 min", "45 s", "2 h 5 min": how long a device has been on the hotspot. */
export function connectedFor (seconds: number | null): string {
  if (seconds === null || seconds < 0) return ''
  if (seconds < 60) return `${Math.floor(seconds)} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

/** Signal bars (1 to 4) for a client's strength in dBm. */
export function dbmLevel (dbm: number | null): 1 | 2 | 3 | 4 {
  if (dbm === null) return 1
  if (dbm >= -55) return 4
  if (dbm >= -65) return 3
  if (dbm >= -75) return 2
  return 1
}

/**
 * "Turns off in 25 min" from the printer's `auto_off_at` (epoch seconds), or
 * null when there is none, or it is already past.
 */
export function autoOffIn (autoOffAt: number | null, nowMs: number = Date.now()): string | null {
  if (autoOffAt === null) return null
  const at = autoOffAt > 1e12 ? autoOffAt : autoOffAt * 1000
  const seconds = Math.round((at - nowMs) / 1000)
  if (seconds <= 0) return null
  const minutes = Math.max(1, Math.round(seconds / 60))
  return `Turns off in ${connectedFor(minutes * 60)}`
}
