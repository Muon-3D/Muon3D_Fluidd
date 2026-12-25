/**
 * What the Connection submenu and the per-printer Connection page show
 * (storyboard v3, frames 2.16a to 2.16l; KAN-9361, KAN-9362, KAN-9364).
 *
 * Pure: the rows are worked out from plain facts, so the component takes them
 * as props and imports nothing from the connection code. `ConnectionRowsInput`
 * is a structural subset of `ConnectionFacts`
 * (services/muon-cloud/connection-facts.ts), so a card hands its facts in as
 * they are; a test hands in plain objects.
 */

export type ConnRoute = 'lan' | 'cloud' | 'ble'
export type ConnMode = 'auto' | ConnRoute

/** Best first: the order Auto tries them (same as route-choice's AUTO_ORDER). */
export const ORDER: readonly ConnRoute[] = ['lan', 'cloud', 'ble']

export const ROUTE_LABEL: Record<ConnRoute, string> = {
  lan: 'Local network',
  cloud: 'Muon3D Cloud',
  ble: 'Bluetooth'
}

export type BadgeTone =
  | 'active' | 'standby' | 'available' | 'unavailable' | 'connecting' | 'reconnecting'
  | 'waiting' | 'next' | 'then' | 'held' | 'pairing' | 'connected'

export interface RowBadge {
  text: string;
  tone: BadgeTone;
  /** Draws a spinner in place of the dot (Connecting, Reconnecting, Pairing). */
  spinner?: boolean;
  /** Draws a pin in place of the dot (Held). */
  pin?: boolean;
}

export type RowActionKind = 'connect' | 'sign-in' | 'link' | 'pair'

export interface RouteRow {
  route: ConnRoute;
  label: string;
  icon: string;
  badge: RowBadge;
  line: string;
  action: { kind: RowActionKind, label: string } | null;
  /** The route Prefer holds: its circle is filled. */
  preferred: boolean;
  canPrefer?: boolean;
  /** Greyed (Unavailable): its circle can't be filled either. */
  unavailable: boolean;
  /** Outlined, as the Bluetooth row is while Chrome's chooser is open (2.16k). */
  focused: boolean;
}

export interface AutoRow {
  label: string;
  /** The page's "Recommended" pill; the menu spells it in the label. */
  badge: string | null;
  line: string;
  selected: boolean;
  canPrefer?: boolean;
}

export interface ConnectionRowsInput {
  active: 'cloud' | 'local' | null;
  /** The open printer's session is not there now (`sessionGone`): `active` still names the way it is opened by. */
  sessionDown?: boolean;
  /** An open or a move is on its way: a session that is down offers nothing to press meanwhile. */
  underWay?: boolean;
  signedIn: boolean;
  linkedMine: boolean;
  shared: boolean;
  onThisNetwork: boolean;
  linkedElsewhere?: boolean;
  canPrefer?: boolean;
  canPair?: boolean;
  relayReachable: boolean;
  relaySessionUp: boolean;
  bluetoothSupported: boolean;
  bluetoothPaired: boolean;
  bleScan: { state: string };
  bluetoothCarrying: boolean;
  bluetoothLinkUp: boolean;
  attempt: ConnRoute | null;
  drop: { route: ConnRoute, secondsLeft: number | null, fallback?: ConnRoute[] } | null;
  sessionMode: ConnMode;
  defaultMode: ConnMode;
}

export interface ConnectionRowsOptions {
  /** `page` is the settings page (2.16j): "Automatic" with a Recommended pill. */
  variant?: 'menu' | 'page';
  /** Who shared the printer, for the cloud line on a shared one (2.16). */
  sharedBy?: string;
}

export interface ConnectionModel {
  auto: AutoRow;
  routes: RouteRow[];
  /** What a lost-connection banner says (2.16g), or null while nothing dropped. */
  lost: { route: ConnRoute, secondsLeft: number | null, next: ConnRoute | null, then: ConnRoute | null } | null;
}

const ICONS: Record<ConnRoute, string> = { lan: 'wifi', cloud: 'cloud', ble: 'bluetooth' }

/** What the person has chosen: a route held this session wins over the saved default. */
export function pickedMode (f: Pick<ConnectionRowsInput, 'sessionMode' | 'defaultMode'>): ConnMode {
  return f.sessionMode !== 'auto' ? f.sessionMode : f.defaultMode
}

/** The route carrying the page now, or null. */
export function routeInUse (f: ConnectionRowsInput): ConnRoute | null {
  if (f.bluetoothCarrying) return 'ble'
  if (f.active === 'local') return 'lan'
  return f.relaySessionUp ? 'cloud' : null
}

function afterwards (trying: ConnRoute, unavailable: Set<ConnRoute>): ConnRoute[] {
  return ORDER.slice(ORDER.indexOf(trying) + 1).filter(r => !unavailable.has(r))
}

interface Base { badge: RowBadge, line: string, action: RouteRow['action'], unavailable: boolean, focused: boolean }

function baseRow (route: ConnRoute, f: ConnectionRowsInput, options: ConnectionRowsOptions, inUse: ConnRoute | null): Base {
  const connect = { kind: 'connect' as const, label: 'Connect' }
  const none: Base = { badge: { text: 'Available', tone: 'available' }, line: '', action: connect, unavailable: false, focused: false }
  // Active is said only of a session that is there. Without one, and until a drop or an attempt says more, the way
  // the printer is opened by is connecting: a move between ways has such a gap, and it is no loss.
  const opening: Base = { ...none, badge: { text: 'Connecting', tone: 'connecting', spinner: true }, line: `Trying ${ROUTE_LABEL[route]}…`, action: f.underWay ? null : connect }
  if (route === 'lan') {
    if (f.active === 'local' || inUse === 'lan') {
      if (f.sessionDown) return opening
      return { ...none, badge: { text: 'Active', tone: 'active' }, line: 'Direct, on this network.', action: null }
    }
    if (!f.onThisNetwork) {
      return { ...none, badge: { text: 'Unavailable', tone: 'unavailable' }, line: "The printer isn't on this network.", action: null, unavailable: true }
    }
    return { ...none, line: 'Direct, on this network.' }
  }
  if (route === 'cloud') {
    if (!f.signedIn) {
      return { ...none, badge: { text: 'Unavailable', tone: 'unavailable' }, line: 'Sign in to use from anywhere.', action: { kind: 'sign-in', label: 'Sign in' }, unavailable: true }
    }
    if (f.linkedElsewhere && !f.shared && !f.linkedMine) {
      return { ...none, badge: { text: 'Unavailable', tone: 'unavailable' }, line: 'Linked to another account.', action: null, unavailable: true }
    }
    if (!f.linkedMine && !f.shared) {
      return { ...none, badge: { text: 'Unavailable', tone: 'unavailable' }, line: 'Link this printer to your account.', action: { kind: 'link', label: 'Link' }, unavailable: true }
    }
    if (inUse === 'cloud') {
      if (f.sessionDown) return opening
      return { ...none, badge: { text: 'Active', tone: 'active' }, line: f.shared && options.sharedBy ? `Through ${options.sharedBy}'s account.` : 'Over the internet, through your Muon3D account.', action: null }
    }
    if (f.relayReachable) {
      return { ...none, badge: { text: 'Available', tone: 'available' }, line: 'Reachable now through the relay.' }
    }
    return { ...none, badge: { text: 'Standby', tone: 'standby' }, line: 'Over the internet, through your Muon3D account.' }
  }
  // Bluetooth
  if (!f.bluetoothSupported) {
    return { ...none, badge: { text: 'Unavailable', tone: 'unavailable' }, line: "Bluetooth isn't available in this browser.", action: null, unavailable: true }
  }
  if (f.bleScan.state === 'pairing') {
    return { badge: { text: 'Pairing', tone: 'pairing', spinner: true }, line: "Choose the printer in Chrome's window.", action: null, unavailable: false, focused: true }
  }
  if (f.bluetoothLinkUp) {
    return { ...none, badge: { text: 'Connected', tone: 'connected' }, line: 'Paired, straight from this device.', action: null }
  }
  if (!f.bluetoothPaired) {
    return { ...none, badge: { text: 'Unavailable', tone: 'unavailable' }, line: 'Not paired on this device.', action: f.canPair === false ? null : { kind: 'pair', label: 'Pair' }, unavailable: true }
  }
  return { ...none, line: 'Nearby, straight from this device.' }
}

/** The rows for one printer, from its facts. */
export function connectionModel (f: ConnectionRowsInput, options: ConnectionRowsOptions = {}): ConnectionModel {
  const page = options.variant === 'page'
  const pick = pickedMode(f)
  const inUse = routeInUse(f)
  const base = {} as Record<ConnRoute, Base>
  for (const r of ORDER) base[r] = baseRow(r, f, options, inUse)
  const unavailable = new Set(ORDER.filter(r => base[r].unavailable))

  // A route being tried (connecting) or one that just dropped (reconnecting): the ones after it wait their turn.
  const trying = f.drop ? f.drop.route : f.attempt
  const queue = pick === 'auto' && trying
    ? f.drop?.fallback?.filter(r => !unavailable.has(r)) ?? afterwards(trying, unavailable)
    : []

  const routes = ORDER.map((route): RouteRow => {
    let { badge, line, action } = base[route]
    const { unavailable: off, focused } = base[route]
    const connectOnce = { kind: 'connect' as const, label: 'Connect' }

    if (!off && !focused) {
      if (f.drop && f.drop.route === route) {
        const seconds = f.drop.secondsLeft
        const then = queue[0]
        const thenName = then === 'cloud' ? 'the cloud' : then === 'ble' ? 'Bluetooth' : then === 'lan' ? 'Local network' : ''
        const tail = thenName ? `, then ${thenName}` : ''
        badge = { text: 'Reconnecting', tone: 'reconnecting', spinner: true }
        line = seconds === null ? `Retrying${tail}.` : `Retrying for ${seconds} s${tail}.`
        action = connectOnce
      } else if (!f.drop && f.attempt === route) {
        badge = { text: 'Connecting', tone: 'connecting', spinner: true }
        line = `Trying ${ROUTE_LABEL[route]}…`
        action = connectOnce
      } else if (queue.includes(route)) {
        const first = queue[0] === route
        const failing = ROUTE_LABEL[trying as ConnRoute]
        if (f.drop) {
          badge = { text: first ? 'Next' : 'Then', tone: first ? 'next' : 'then' }
          line = first ? `Takes over if ${failing} stays down.` : 'Last, if it is detected.'
        } else {
          badge = { text: 'Waiting', tone: 'waiting' }
          line = first ? `Next, if ${failing} is down.` : 'Last, if it is detected.'
        }
        action = connectOnce
      } else if (pick === route && ((inUse === route && !(f.sessionDown && route !== 'ble')) || (f.bluetoothLinkUp && route === 'ble'))) {
        badge = { text: 'Held', tone: 'held', pin: true }
        action = null
      } else if (pick !== 'auto' && pick !== route && action?.kind === 'connect') {
        line = `Not used. You chose ${ROUTE_LABEL[pick]}.`
      }
    }
    return { route, label: ROUTE_LABEL[route], icon: ICONS[route], badge, line, action, preferred: pick === route, unavailable: off, focused, ...(f.canPrefer === false ? { canPrefer: false } : {}) }
  })

  const auto: AutoRow = {
    label: page ? 'Automatic' : 'Auto (recommended)',
    badge: page ? 'Recommended' : null,
    line: pick === 'auto'
      ? 'Uses your network first, then Muon3D Cloud, then Bluetooth.'
      : `Off. You chose ${ROUTE_LABEL[pick]}. Fill this circle to go back to Auto.`,
    selected: pick === 'auto',
    ...(f.canPrefer === false ? { canPrefer: false } : {})
  }

  let lost: ConnectionModel['lost'] = null
  if (f.drop) {
    lost = { route: f.drop.route, secondsLeft: f.drop.secondsLeft, next: queue[0] ?? null, then: queue[1] ?? null }
  }
  return { auto, routes, lost }
}
