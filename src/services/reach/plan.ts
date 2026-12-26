/**
 * The ways to reach a printer, in order (KAN-12771). Pure: it is told everything and calls nothing.
 *
 * This is step 1: it writes down TODAY's order for every asker, differences and all, and nothing calls it
 * yet. Each difference between today's callers is a named flag in `RULES`, with the code it was read from.
 * A flag is changed or removed in its own commit, with what a person then sees differently. Every flag is read by
 * `plan`; what differs otherwise is written in the asker's own function below.
 *
 * The emergency stop does not use this: it goes out on every way at once. A test keeps it that way.
 */
import { HEAD_START_MS, REMEMBERED_HEAD_START_MS } from '@/services/muon-cloud/secure-head-start'
import type { Asker, HeldMode, Plan, PlanBrowser, PlanPrinter, Skip, Try, Way } from './types'

export * from './types'

/** Today's limits, copied from where each is set; the callers take these over as they move here. */
export const LIMITS = {
  /** connect-in-place.ts: PROBE_MS, TRY_GAP_MS and RETRY_PROBE_MS, the name's two tries. */
  secureName: 15_000 + 1_000 + 10_000,
  /** connect-in-place.ts QUICK_MS: an automatic move off a working session asks the name twice. */
  secureNameQuick: 2 * 2_000,
  /** connect-in-place.ts WT_BESIDE_MS: WebTransport's time alone when Muon3D can carry the printer. */
  webTransportBeside: 1_500,
  /** activate.ts REMOTE_OPEN_TIMEOUT_MS: Muon3D and Bluetooth. */
  managed: 30_000,
  /** activate.ts LOCAL_OPEN_TIMEOUT_MS: an address on a page the printer serves. */
  direct: 45_000,
  /** direct-address.ts PROBE_MS and ASKING_MS: without and with the browser's question open. */
  plain: 8_000,
  plainAsking: 45_000
}

export interface Rules {
  /** A held Muon3D or Bluetooth choice keeps the secure ways from being tried. */
  skipsNameWhenHeld: boolean
  /** The click forgets the route menu's choice. */
  resetsHeldMode: boolean
  /** Which addresses a plain try may use. */
  plainFrom: 'known' | 'listed'
  /** Bluetooth follows a failed Muon3D open when the device is heard or granted. */
  bluetoothAfterMuon3D: boolean
  /** A name that was only slow gets the rest of its time at the end. */
  retriesSlowName: boolean
  /** Ends in the question about `muon3d.local`. */
  asks: boolean
}

export const RULES: Readonly<Record<Asker, Rules>> = {
  // mixins/printer-entries.ts openCloudEntry (847) and openManagedRoute (255).
  'account-card': { skipsNameWhenHeld: true, resetsHeldMode: true, plainFrom: 'known', bluetoothAfterMuon3D: true, retriesSlowName: true, asks: true },
  // printer-entries.ts openLocalEntry (1326), connectLocal (1271), connectLocalFromHostedPage (1093) unpicked.
  'saved-card': { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: true, retriesSlowName: true, asks: true },
  // printer-entries.ts openFoundEntry (1334), then as a saved card.
  'found-tile': { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: true, retriesSlowName: true, asks: true },
  // printer-entries.ts connectLocalFromHostedPage (1093), picked.
  'connect-locally': { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: false, retriesSlowName: true, asks: false },
  // printer-entries.ts connectCloud (1020) with a picked route: that one and no other.
  'pick-muon3d': { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: false, retriesSlowName: false, asks: false },
  // printer-entries.ts connectOverBluetooth (774).
  'pick-bluetooth': { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: false, retriesSlowName: false, asks: false },
  // services/printer-pages/index.ts openSavedPlain (472), savedByName (587), openPrinterAt (777).
  reload: { skipsNameWhenHeld: true, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: false, retriesSlowName: true, asks: false },
  // components/layout/BluetoothFallbackBanner.vue autoTick (551), availability (396), lanReachable (180): this
  // network is automatic only over a secure name on the https page, so a plain address is never its way.
  'automatic-move': { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: false, retriesSlowName: false, asks: false },
  // services/muon-cloud/connect-in-place.ts tryNetworkRoutes (558).
  'signed-out': { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'listed', bluetoothAfterMuon3D: false, retriesSlowName: true, asks: true },
  // services/print-many/route.ts resolveRoute (508), services/slicer-bridge/printManyRoutes.ts chosenRouteFor (111).
  print: { skipsNameWhenHeld: false, resetsHeldMode: false, plainFrom: 'known', bluetoothAfterMuon3D: false, retriesSlowName: false, asks: false }
}

/** The route in force: the menu's choice, else "through Muon3D" where that was chosen, else automatic. */
export function heldRoute (printer: Pick<PlanPrinter, 'held'>): HeldMode {
  return printer.held.mode ?? (printer.held.relay ? 'cloud' : 'auto')
}

/** Collects the tries and why each other way was passed over. */
class Draft {
  readonly tries: Try[] = []
  private readonly reasons = new Map<Way, string>()

  constructor (readonly printer: PlanPrinter, readonly browser: PlanBrowser, readonly rules: Rules) {}

  add (way: Way, why: string, o: Partial<Omit<Try, 'way' | 'why'>> = {}) {
    this.tries.push({ way, target: null, startAfterMs: 0, limitMs: LIMITS.managed, needs: 'nothing', ...o, why })
  }

  skip (way: Way, why: string) {
    if (!this.reasons.has(way)) this.reasons.set(way, why)
  }

  done (thenAsk = this.rules.asks): Plan {
    const tried = new Set(this.tries.map(t => t.way))
    const ways: Way[] = this.browser.hosted
      ? ['secure-name', 'webtransport', 'muon3d', 'bluetooth', 'plain']
      : ['direct', 'muon3d', 'bluetooth']
    const skipped: Skip[] = ways.filter(way => !tried.has(way))
      .map(way => ({ way, why: this.reasons.get(way) ?? 'not one of the ways for this' }))
    return { tries: this.tries, skipped, thenAsk }
  }

  /** The name this page may dial: none on a page a printer serves, nor for the name the page is already on. */
  get name (): string | null {
    const { secureName } = this.printer
    return this.browser.hosted && secureName !== this.browser.pageHost ? secureName : null
  }

  get nameless (): boolean {
    return this.browser.hosted && this.printer.webTransport && this.browser.webTransport
  }

  get muon3dOnline (): boolean {
    return !!this.printer.account?.online
  }

  /** The secure name, and WebTransport beside it once it has had its head start. False when neither is there. */
  secure (o: { quick?: boolean, ignoreHeld?: boolean, afterName?: boolean } = {}): boolean {
    const { printer, browser, rules } = this
    if (!browser.hosted) return false
    const held = !o.ignoreHeld && rules.skipsNameWhenHeld && (printer.held.relay || printer.held.bluetooth)
    if (held) {
      this.skip('secure-name', 'Muon3D or Bluetooth is held')
      this.skip('webtransport', 'Muon3D or Bluetooth is held')
      return false
    }
    const name = this.name
    const nameLimit = o.quick ? LIMITS.secureNameQuick : LIMITS.secureName
    if (name) this.add('secure-name', 'its own secure name on this network', { target: name, limitMs: nameLimit, needs: browser.localNetwork === 'prompt' ? 'permission' : 'nothing' })
    else this.skip('secure-name', printer.secureName ? 'this page is already on that name' : 'it has no secure name')
    if (this.nameless) {
      // With the browser's question open and no Muon3D to fall to, the name is waited for in full.
      const asking = browser.localNetwork === 'prompt' && !this.muon3dOnline
      const headStart = printer.slowName ? REMEMBERED_HEAD_START_MS : HEAD_START_MS
      // Without a head start the dial waits for the name to fail (connect-in-place.ts connectInPlace, 342).
      const beside = !!name && !o.afterName
      this.add('webtransport', 'the secure way without the name', {
        startAfterMs: !beside ? 0 : asking ? nameLimit : headStart,
        ...(beside ? { beside: true as const } : {}),
        limitMs: this.muon3dOnline ? LIMITS.webTransportBeside : null
      })
    } else this.skip('webtransport', printer.webTransport ? 'this browser has no WebTransport' : 'no listing for it')
    return !!name || this.nameless
  }

  slowName () {
    if (!this.rules.retriesSlowName || !this.tries.some(t => t.way === 'secure-name')) return
    this.add('secure-name', 'the name gets the rest of its time', { target: this.name, limitMs: LIMITS.secureName, when: 'name-was-slow' })
  }

  /** Opens with the account's Muon3D way, then Bluetooth where the asker falls back to it. */
  muon3d (why = 'through Muon3D') {
    const { printer, rules } = this
    if (!printer.account) return this.skip('muon3d', 'not on this account')
    this.add('muon3d', why)
    if (rules.bluetoothAfterMuon3D && printer.bluetooth) this.bluetooth('Muon3D did not carry it')
  }

  bluetooth (why: string) {
    const { printer, browser } = this
    if (!browser.bluetooth) return this.skip('bluetooth', 'this browser has no Bluetooth')
    this.add('bluetooth', why, { needs: printer.bluetooth ? 'nothing' : 'permission' })
  }

  direct () {
    if (this.printer.address) this.add('direct', 'its address on this network', { target: this.printer.address, limitMs: LIMITS.direct })
    else this.skip('direct', 'no address for it')
  }

  /** The unencrypted address, from the https page only. */
  plain (why = 'without encryption, over this network') {
    const { printer, browser, rules } = this
    if (!browser.hosted) return
    const addresses = rules.plainFrom === 'listed' ? printer.plain.listed : printer.plain.known
    if (!addresses.length) return this.skip('plain', 'no address for it on this network')
    if (browser.localNetwork === 'unsupported') return this.skip('plain', "this browser can't reach it from this page")
    // direct-address.ts connectByAddress asks wt-open.ts secureBeforePlain (33) first, which dials WebTransport whatever
    // is held, and before it looks at the permission.
    if (this.nameless && !this.tries.some(t => t.way === 'webtransport')) this.add('webtransport', 'asked for before any plain address', { limitMs: null })
    if (browser.localNetwork === 'denied') return this.skip('plain', 'the browser keeps this page off the local network')
    // wt-open.ts secureBeforePlain: Muon asks first only where there was a secure way without the name to fail.
    const consent = this.nameless && !printer.plainChosen
    const asking = browser.localNetwork === 'prompt'
    this.add('plain', why, {
      target: addresses.join(' '),
      limitMs: asking ? LIMITS.plainAsking : LIMITS.plain,
      needs: consent ? 'consent' : asking ? 'permission' : 'nothing',
      ...(this.nameless ? { when: 'not-on-webtransport' as const } : {})
    })
  }
}

function accountCard (d: Draft) {
  const { printer, browser } = d
  if (printer.onlyHeardOverBluetooth && printer.account && printer.bluetooth === 'heard') {
    d.bluetooth('only Bluetooth hears it')
    return d.done(false)
  }
  if (!browser.hosted) {
    if (printer.answering || (!d.muon3dOnline && printer.address)) d.direct()
    d.muon3d()
    return d.done()
  }
  // printer-entries.ts 866-867: on the page's own name neither secure way is tried.
  if (printer.secureName === browser.pageHost) {
    d.skip('secure-name', 'this page is already on that name')
    d.skip('webtransport', 'this page is already on that name')
  }
  if (printer.account && printer.secureName !== browser.pageHost) d.secure()
  if (d.muon3dOnline) d.muon3d()
  else if (printer.bluetooth === 'heard') d.bluetooth('heard here, and not on Muon3D')
  d.plain()
  if (!d.muon3dOnline) d.muon3d('the list may be behind')
  d.slowName()
  return d.done()
}

/** A click on a saved or found printer: no route was picked. */
function unpicked (d: Draft) {
  const { printer, browser } = d
  if (!browser.hosted) {
    d.direct()
    return d.done(false)
  }
  d.secure()
  const better = d.muon3dOnline || (!!d.name && printer.bluetooth === 'heard')
  if (!better) d.plain()
  // printer-entries.ts 1188-1189 opens these as automatic moves, which 257 and 263 refuse while a route is held.
  if (heldRoute(printer) !== 'auto') {
    d.skip('muon3d', 'a route is held')
    d.skip('bluetooth', 'a route is held')
  } else if (d.muon3dOnline) d.muon3d()
  else if (printer.bluetooth === 'heard') d.bluetooth('heard here')
  if (better) d.plain('nothing encrypted carried it')
  d.slowName()
  return d.done()
}

function foundTile (d: Draft) {
  // found-open.ts: a tile of the account's own printer goes straight to Muon3D, unless WebTransport is listed.
  if (d.browser.hosted && d.printer.account && !(d.muon3dOnline && d.printer.webTransport)) {
    d.add('muon3d', "the account's own printer")
    return d.done(false)
  }
  return unpicked(d)
}

function connectLocally (d: Draft) {
  if (!d.browser.hosted) d.direct()
  else {
    d.secure()
    d.plain()
    d.slowName()
  }
  return d.done()
}

function reload (d: Draft) {
  const { printer, browser } = d
  const mode = heldRoute(printer)
  const routed = printer.held.relay || printer.held.bluetooth || mode === 'cloud' || mode === 'ble'
  // Whether the saved entry is what opens (printer-pages/index.ts). On the https page an account's printer is opened as
  // the account's (pickTarget 186), unless it is saved here by its name and no route holds it (savedByName 587).
  const asSaved = !!printer.savedAs && (!browser.hosted || !printer.account || (printer.savedAs === 'secure-name' && !routed))
  if (asSaved) {
    if (!browser.hosted) {
      d.direct()
      return d.done(false)
    }
    // Saved by its secure name, held on a route, on no account: opened at that name and no other way.
    if (printer.savedAs === 'secure-name' && routed) {
      d.add('secure-name', 'the address it was saved at', { target: printer.secureName, limitMs: LIMITS.direct })
      return d.done(false)
    }
    // openSavedPlain (472) asks the name whatever is held.
    d.secure({ ignoreHeld: true })
    if (mode === 'lan') d.skip('muon3d', 'Connect locally is held')
    else if (d.muon3dOnline) d.muon3d()
    else d.skip('muon3d', printer.account ? 'not connected to Muon3D' : 'not on this account')
    if (printer.openedPlainBefore) d.plain()
    else d.skip('plain', 'waits for a click: never opened without encryption here')
    d.slowName()
    return d.done(false)
  }
  if (printer.held.bluetooth) {
    d.bluetooth('Bluetooth is held')
    return d.done(false)
  }
  d.secure()
  // openPrinterAt (777): with the relay chosen the whole secure block, Connect locally's part too, is passed over.
  if (mode === 'lan' && browser.hosted && !printer.held.relay) {
    d.skip('muon3d', 'Connect locally is held')
    d.slowName()
    if (printer.openedPlainBefore) d.plain()
    else d.skip('plain', 'waits for a click: never opened without encryption here')
    return d.done(false)
  }
  d.muon3d()
  d.slowName()
  d.skip('plain', "a reload of an account's printer never takes it")
  return d.done(false)
}

const RANK = { lan: 0, cloud: 1, ble: 2 } as const

function automaticMove (d: Draft) {
  const { printer, browser } = d
  const nothing = browser.offline ? 'this device is offline' : heldRoute(printer) !== 'auto' ? 'the person chose a route' : null
  if (nothing) {
    for (const way of ['direct', 'secure-name', 'webtransport', 'muon3d', 'bluetooth', 'plain'] as Way[]) d.skip(way, nothing)
    return d.done()
  }
  const above = printer.movingFrom ? RANK[printer.movingFrom] : 3
  // This network is an automatic way only over a name (hosted), or at an address (a printer's own page).
  if (above > RANK.lan) {
    if (!browser.hosted) d.direct()
    // connectLocalInPlaceAuto (printer-entries.ts 1233): no head start.
    else if (d.name) d.secure({ quick: !!printer.movingFrom, afterName: true })
    else {
      d.skip('secure-name', 'it has no secure name')
      d.skip('webtransport', 'an automatic move needs a secure name')
    }
  }
  // One move dials one of these, the best there is (route-choice.ts autoMove, 103); the order is their rank.
  if (above > RANK.cloud) {
    if (d.muon3dOnline && !printer.account?.relayJustLost) d.add('muon3d', 'through Muon3D')
    else d.skip('muon3d', printer.account ? 'not connected to Muon3D' : 'not on this account')
  }
  if (above > RANK.ble) {
    // BluetoothFallbackBanner.vue availability (396): only the automatic move looks at the radio.
    if (browser.radioOff) d.skip('bluetooth', "this device's Bluetooth is off")
    else if (printer.bluetooth) d.bluetooth('heard or already allowed')
    else d.skip('bluetooth', 'not heard, and an automatic move opens no chooser')
  }
  d.skip('plain', 'an automatic move never takes it')
  return d.done()
}

function signedOut (d: Draft) {
  d.secure()
  if (d.muon3dOnline) d.muon3d()
  else d.skip('muon3d', 'nobody is signed in, or it is not online there')
  if (d.printer.bluetooth) d.bluetooth('heard or already allowed')
  else d.skip('bluetooth', 'not heard nearby')
  const at = d.tries.length
  // connect-in-place.ts 603: the address follows a name that did not answer; with no name it is never tried.
  if (d.name) d.plain()
  else d.skip('plain', 'no secure name was asked first')
  // connect-in-place.ts 599: only after a name that ended unreachable, late, answered or slow, not one that was blocked
  // or did not open. This holds beside whatever else the try waits for.
  const plain = d.tries.slice(at).find(t => t.way === 'plain')
  if (plain) plain.nameGate = true
  d.slowName()
  return d.done()
}

function print (d: Draft) {
  const { printer } = d
  const held = heldRoute(printer)
  // printManyRoutes.ts chosenRouteFor (111): the open session serves a held route only when it is on that route.
  if (printer.open && (held === 'auto' || !printer.movingFrom || printer.movingFrom === held)) d.add('current', 'the session that is open', { limitMs: null })
  else if (held === 'ble' || (held === 'auto' && printer.held.bluetooth)) d.bluetooth('Bluetooth is held')
  else if (held === 'cloud') d.muon3d('Muon3D is held')
  else if (held === 'lan') d.direct()
  else {
    const lanFirst = !!printer.answering || !printer.account
    if (lanFirst) d.direct()
    // route.ts resolveRoute passes over Muon3D only for a printer whose one sign of life is Bluetooth.
    if (!(printer.account && printer.onlyHeardOverBluetooth)) d.muon3d()
    if (printer.bluetooth === 'heard') d.bluetooth('heard here')
    if (!lanFirst) d.direct()
  }
  return d.done(false)
}

const ASKERS: Readonly<Record<Asker, (d: Draft) => Plan>> = {
  'account-card': accountCard,
  'saved-card': unpicked,
  'found-tile': foundTile,
  'connect-locally': connectLocally,
  'pick-muon3d': d => {
    d.muon3d()
    return d.done()
  },
  'pick-bluetooth': d => {
    d.bluetooth('the person picked Bluetooth')
    return d.done()
  },
  reload,
  'automatic-move': automaticMove,
  'signed-out': signedOut,
  print
}

export function plan (printer: PlanPrinter, browser: PlanBrowser, asker: Asker): Plan {
  const rules = RULES[asker]
  // A card for the printer that is already open goes to it, and tries nothing (openCloudEntry 852; openLocalEntry 1327,
  // where being the chosen printer is enough).
  if (printer.open && (asker === 'account-card' || asker === 'saved-card')) {
    const d = new Draft(printer, browser, rules)
    d.add('current', 'it is open already', { limitMs: null })
    return d.done(false)
  }
  const known = rules.resetsHeldMode ? { ...printer, held: { ...printer.held, mode: 'auto' as const } } : printer
  return ASKERS[asker](new Draft(known, browser, rules))
}
