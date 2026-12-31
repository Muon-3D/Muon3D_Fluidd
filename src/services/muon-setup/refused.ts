/** What is said when a printer that is not set up refuses something a person pressed. Only background reads are silent. */
import i18n from '@/plugins/i18n'
import { isOwnHotspot } from '@/services/muon-cloud/private-address'
import type { NotYet } from './waiting'

export function setupAddressMessage (message: unknown): string | null {
  if (typeof message !== 'string' || !/(?:^|muon_setup:)\s*(?:Host|Origin) is not this printer/i.test(message)) return null
  return i18n.t(isOwnHotspot(location.hostname) ? 'app.muon.setup.start.hotspot' : 'app.muon.setup.start.wrong_page').toString()
}

export const notYetMessage = (reason: NotYet, name: string): string =>
  i18n.t(reason === 'nobody_pressed_yet' ? 'app.muon.setup.not_set_up.press_body' : 'app.muon.setup.not_set_up.body', { name }).toString()

/** Requests Control makes by itself: reads, and its own bookkeeping. Anything else is taken to be a person's press. */
const BACKGROUND_METHOD = /^server\.(database|connection)\.|^access\.|^server\.muon\.(setup|identity)$|(^|\.)(info|list|query|status|identify|identity|subscribe|roots|metadata|thumbnails|totals|get|get_\w+|temperature_store|gcode_store|help|objects|devices|system_info|proc_stats)$/

export const isBackgroundMethod = (method: string | undefined): boolean => !!method && BACKGROUND_METHOD.test(method)

export const isBackgroundRequest = (method: string | undefined, path: string): boolean =>
  (method ?? 'get').toLowerCase() === 'get' || /^\/?(server\/database|server\/connection|access\/(?!login(?:$|[/?])))/.test(path)
