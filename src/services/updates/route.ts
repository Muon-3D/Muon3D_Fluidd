/**
 * Updates from Control over any way (KAN-13070).
 *
 * On the printer's own address Control calls the printer's update routes through
 * Moonraker (`/server/aux/update/...`). Over Bluetooth or Muon3D (the managed
 * session) and over WebTransport that prefix is closed, and muon-link answers the same jobs
 * itself under `/muon-link/update/...`, passing them on to the printer, whose permission
 * store decides who may. This file is the one place that picks the route. Every caller
 * asks for the old `/server/aux/update/...` path through `updateHttp`, as the network
 * routes do in `services/wifi/network-route.ts`.
 *
 * What the printer's version or the way does not offer comes back as `notOffered`, with
 * one plain line, so no screen is left asking for ever and none says "up to date" for
 * something it could not read. A refusal for this person and a printer that does not
 * answer stay what they were: the status and body come back as they are, or the call
 * throws.
 *
 * - Every printer today: status, install and presence (read and set).
 * - A later printer version: history, auto_install (read and set) and check.
 * - WebTransport refuses all of /muon-link/ for now except two reads, and is to open the update
 *   routes later, not presence. Today's refusal reads as "not offered by this version".
 */
import { isManagedApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { classifyRefusal } from '@/services/wifi/panel-only'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export const AUX_UPDATE_PREFIX = '/server/aux/update'
export const LINK_UPDATE_PREFIX = '/muon-link/update'

/** plain: the printer's own address. managed: Bluetooth or Muon3D. wt: WebTransport on this network. */
export type UpdateWay = 'plain' | 'managed' | 'wt'

export const updateWayOf = (apiUrl: string | null | undefined): UpdateWay =>
  isManagedApiUrl(apiUrl) ? 'managed' : isWebTransportApiUrl(apiUrl) ? 'wt' : 'plain'

export type UpdateRoute = 'status' | 'install' | 'history' | 'auto_install' | 'presence' | 'check'

/** What each route is called in a sentence that starts with it. */
const WHAT: Record<UpdateRoute, { name: string, verb: string }> = {
  status: { name: 'Update details', verb: 'need' },
  install: { name: 'Installing from here', verb: 'needs' },
  history: { name: 'The full update history', verb: 'needs' },
  auto_install: { name: 'Automatic updates', verb: 'need' },
  presence: { name: 'The press-the-knob setting', verb: 'needs' },
  check: { name: 'Check now', verb: 'needs' }
}

const ROUTES: Array<{ method: 'GET' | 'POST', route: UpdateRoute }> = [
  { method: 'GET', route: 'status' },
  { method: 'POST', route: 'install' },
  { method: 'GET', route: 'history' },
  { method: 'GET', route: 'auto_install' },
  { method: 'POST', route: 'auto_install' },
  { method: 'GET', route: 'presence' },
  { method: 'POST', route: 'presence' },
  { method: 'POST', route: 'check' }
]

/** The route a printer path names, or null for any other path. */
export function routeOf (method: string | undefined, url: string | undefined): UpdateRoute | null {
  const match = url ? new RegExp(`^${AUX_UPDATE_PREFIX}/([a-z_]+)(?:[?#].*)?$`).exec(url) : null
  const verb = (method ?? 'get').toUpperCase()
  return ROUTES.find(r => r.route === match?.[1] && r.method === verb)?.route ?? null
}

/** The muon-link path for a route. */
export const linkUpdateUrl = (route: UpdateRoute): string => `${LINK_UPDATE_PREFIX}/${route}`

/** The path `check` is asked on over a way that has no socket call for it. */
export const CHECK_PATH = `${AUX_UPDATE_PREFIX}/check`

export type NotOfferedWhy = 'version' | 'way'

/** One plain line for what is not offered. Never says the printer is up to date. */
export function notOfferedLine (route: UpdateRoute, why: NotOfferedWhy, printer: string): string {
  const { name, verb } = WHAT[route]
  // Only WebTransport has a route that never will: the person is on the printer's Wi-Fi already, and what works is
  // the printer itself or Control opened at its own address.
  if (why === 'way') return `${name} can't be changed over this connection. Do it at the printer, or open ${PRODUCT_FULL} at its own address.`
  return `${name} ${verb} a newer version on ${printer}.`
}

export interface UpdateReply {
  status: number
  data?: unknown
  /** Set when this printer version or way does not have the route. */
  notOffered?: { why: NotOfferedWhy, line: string }
}

interface Http {
  get: (url: string, config?: any) => Promise<{ status: number, data?: unknown }>
  post: (url: string, body?: unknown, config?: any) => Promise<{ status: number, data?: unknown }>
}

/**
 * Whether the answer to a muon-link update route says "no such route here":
 * 404 on any way, and over WebTransport the 403 that stands in for a route it does not
 * serve yet. A 403 that names who may (the printer's permission store) is a refusal for
 * this person and stays one.
 */
function absent (way: UpdateWay, status: number, data: unknown): boolean {
  if (status === 404) return true
  if (way !== 'wt' || status !== 403) return false
  return classifyRefusal({ response: { status, data } }).kind !== 'permission'
}

export interface UpdateHttp {
  way: UpdateWay
  get: (url: string, config?: any) => Promise<UpdateReply>
  post: (url: string, body?: unknown, config?: any) => Promise<UpdateReply>
  /**
   * Check for a new version now. `plainCheck` is the call made on the printer's own address
   * (a socket call, with nothing to wait on); over the other ways it is POST /muon-link/update/check.
   */
  check: (plainCheck: () => void) => Promise<UpdateReply>
}

/**
 * The one client for the printer's update routes. `http` is Fluidd's own client, whichever
 * transport it is bound to; `apiUrl` says which way that is; `printer` is the name used in the lines.
 * On the printer's own address it only passes the call on, so nothing there changes.
 */
export function updateHttp (http: Http, apiUrl: string | null | undefined, printer: string): UpdateHttp {
  const way = updateWayOf(apiUrl)

  async function send (method: 'GET' | 'POST', url: string, body: unknown, config: any): Promise<UpdateReply> {
    if (way === 'plain') return method === 'GET' ? http.get(url, config) : http.post(url, body, config)
    const route = routeOf(method, url)
    // A path with no muon-link route never leaves: there is nothing to ask for.
    if (!route) return { status: 404, notOffered: { why: 'way', line: notOfferedLine('status', 'way', printer) } }
    const settled = { ...config, validateStatus: () => true }
    const link = linkUpdateUrl(route)
    const r = method === 'GET' ? await http.get(link, settled) : await http.post(link, body, settled)
    if (absent(way, r.status, r.data)) {
      const why: NotOfferedWhy = way === 'wt' && route === 'presence' ? 'way' : 'version'
      return { status: r.status, data: r.data, notOffered: { why, line: notOfferedLine(route, why, printer) } }
    }
    return r
  }

  return {
    way,
    get: (url, config) => send('GET', url, undefined, config),
    post: (url, body, config) => send('POST', url, body, config),
    check: async plainCheck => {
      if (way === 'plain') {
        plainCheck()
        return { status: 202 }
      }
      return send('POST', CHECK_PATH, undefined, {})
    }
  }
}
