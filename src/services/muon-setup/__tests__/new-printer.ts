/**
 * A brand-new printer for tests: its set-up service, and which other requests it takes, before, during and after set-up.
 *
 * Its rules are not from memory. `fixtures/new-printer.recorded.json` holds what the printer's own software answered to
 * the same requests, and new-printer.spec.ts holds this file to every one of those answers. When the printer's software
 * changes, record again; the spec then says what has to change here.
 *
 * It is plain logic with no network, so unit tests and the browser tests (e2e/control/new-printer-fake.ts) share it.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

export type Via = 'hotspot' | 'lan' | 'bluetooth' | 'panel'

export interface Ask {
  /** Which device asks; over Bluetooth this is also its key. */
  who?: string;
  via?: Via;
  method: string;
  path: string;
  args?: Record<string, Json>;
  /** The page's origin and the name it asked at, where they are not the printer's own. */
  origin?: string;
  host?: string;
}

export interface Answer { status: number, body: Json }

interface Device { who: string, via: Via, token: string | null, clientId: string | null, current: boolean, device: string | null, origin: string, key: string | null, args: Record<string, Json> }
interface Known { who: string, clientId: string | null, token: string | null, origin: string, key: string | null, device: string | null, surface?: string, until?: number, id?: string }

export const SETUP = '/server/muon/setup'
const HERE = dirname(fileURLToPath(import.meta.url))
export const recording: Json = JSON.parse(readFileSync(join(HERE, 'fixtures/new-printer.recorded.json'), 'utf8'))

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const ORDER = ['language', 'network', 'name', 'update', 'remote', 'ready']
const OPEN_BEFORE_PRESS = ['GET /server/muon/identity', 'GET /server/info', 'GET /access/info', 'GET /access/oneshot_token', 'POST /server/connection/identify']
const LEASE = 30
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url')
const sha = (...parts: Uint8Array[]) => createHash('sha256').update(Buffer.concat(parts)).digest()
const LABEL = Buffer.from('muon-setup-compare-v1')

const failure = (code: string, message: string, detail: Json = {}) => ({ code, message, detail })
const refused = (status: number, message: string, body: Json = {}): Answer => ({ status, body: { ...body, error: { code: status, message } } })

export class NewPrinter {
  doc: Json = copy(recording.document)
  options: Json = copy(recording.options)
  networks: Json[] = [{ ssid: 'HomeWiFi', security: 'wpa2', signal: 80, band: '2.4', channel: 6, bssids: 1, saved: false, in_use: false, supported: true, channel_permitted: true }]

  /** The printer has not found out yet whether it is new. */
  undecided = false
  pressed = false
  /** The password that fits; anything else is refused by the network. Null: every one fits. */
  password: string | null = null
  /** Every request, in order. */
  asked: Array<Ask & { status: number }> = []
  /** Called after a change that the printer announces. */
  onChange: (() => void) | null = null
  /** Seconds, moved by `wait` alone. */
  now = 1000

  /** Whether the image can make the eight characters; without it the screen shows the six of the Bluetooth connection. */
  compares = true
  /** The two ends a Bluetooth comparison is bound to. */
  printerId: string = recording.printerId
  clientId: string = recording.clientId

  private token: string | null = null
  private origin: string | null = null
  private key: string | null = null
  private renewed = -Infinity
  private progressed = false
  private allowed: Known[] = []
  private away: Known[] = []
  private asking: Known | null = null
  private unanswered: Known[] = []
  private compare: Json = null
  private tokens = 0
  private pendingOp: (() => void) | null = null
  /** Over Bluetooth: whether a device has shown that it knows this version of set-up. */
  private heard: Record<string, boolean> = {}

  // ---- What a page does -------------------------------------------------------------------------------------------

  ask (ask: Ask): Answer {
    const answer = this.answer({ who: 'laptop', via: 'hotspot', args: {}, ...ask })
    this.asked.push({ ...ask, status: answer.status })
    return copy(answer)
  }

  /** What is posted to set-up, in order: `driver`, `language`, … */
  get posts (): string[] {
    return this.asked.filter(a => a.method === 'POST' && a.path.startsWith(`${SETUP}/`)).map(a => a.path.slice(SETUP.length + 1))
  }

  // ---- What happens at the printer, and by itself ------------------------------------------------------------------

  /** The join or the region that runs is over. */
  operationOver () {
    const over = this.pendingOp
    this.pendingOp = null
    this.doc.op = null
    over?.()
    this.onChange?.()
  }

  get busy (): boolean { return !!this.doc.op }

  press () { this.pressed = true; this.onChange?.() }

  wait (seconds: number) {
    this.now += seconds
    if (this.asking && this.asking.until! <= this.now) {
      this.unanswered.push({ ...this.asking, until: this.now + 60 })
      this.asking = null
    }
    this.onChange?.()
  }

  clockSynced () { this.doc.clock.synced = true }

  /** The account link has its code. */
  codeMade () {
    this.doc.steps.remote.link = { phase: 'code', code: '482913', expires_at: 1, url: 'https://control.muon3d.com/link?code=482913', account: '', linked: false }
    this.doc.rev++
    this.onChange?.()
  }

  /** Yes or no at the printer's screen to the device that asks, or a turned-away one let in after all. */
  answerAtScreen (allow: boolean) {
    this.answer({ method: 'POST', via: 'panel', path: `${SETUP}/driver/answer`, args: { id: this.asking?.id ?? this.away[0]?.id, allow } })
  }

  /** The characters on the printer's screen. */
  get onScreen (): string | null { return this.state({ via: 'panel' }).nearby?.code ?? null }

  // ---- The rules ---------------------------------------------------------------------------------------------------

  private get complete (): boolean { return !this.undecided && this.doc.state === 'complete' }

  private answer (ask: Ask): Answer {
    const { method, path, via } = ask
    const setup = path === SETUP || path.startsWith(`${SETUP}/`) || path.startsWith('/server/muon/link')
    const stop = path === '/printer/emergency_stop'
    const held = `'${path}' is not available`
    if (via !== 'panel' && !setup && !stop) {
      if (via === 'bluetooth' && !this.complete) return refused(403, `${held} over Bluetooth while this printer is being set up. A phone setting it up over Bluetooth reaches the setup routes only.`)
      if (!this.pressed && !OPEN_BEFORE_PRESS.includes(`${method} ${path}`)) {
        return refused(403, `${held} yet: this printer is new, and nobody has pressed its knob. Press it once at the printer.`, { reason: 'nobody_pressed_yet' })
      }
      if (!this.complete && method !== 'GET' && path !== '/server/connection/identify') {
        return refused(403, `${held} yet: this printer is still being set up. Finish the setup first.`, { reason: 'setup_not_finished' })
      }
    }
    if (!setup) return this.elsewhere(ask)
    if (method === 'POST' && via !== 'panel' && via !== 'bluetooth') {
      const own = (host: string) => ['muon3d.local', '10.42.0.1', '192.168.1.37', 'localhost', 'muon-mallow-8a7f.local'].includes(host.toLowerCase())
      if (ask.host && !own(ask.host)) return refused(403, 'muon_setup: Host is not this printer')
      if (ask.origin && !own(new URL(ask.origin).hostname)) return refused(403, 'muon_setup: Origin is not this printer')
    }
    return this.setup(ask, path.slice(SETUP.length).replace(/^\//, ''))
  }

  /** Requests that got through and are not about set-up. */
  elsewhere (ask: Ask): Answer {
    if (ask.path === '/server/muon/identity') {
      return { status: 200, body: { name: this.doc.printer.name, source: 'derived', derived_name: 'mallow', suffix: '8a7f', display: this.doc.printer.display, ssid: this.doc.hotspot.ssid, endpoint_id: this.printerId, fingerprint: 'SHA256:placeholder', setup: this.undecided ? 'complete' : this.doc.state, entry: 'open' } }
    }
    return { status: 200, body: { reached: true } }
  }

  private device (ask: Ask): Device {
    const args = ask.args ?? {}
    const via = ask.via ?? 'hotspot'
    const who = ask.who ?? 'laptop'
    return {
      who,
      via,
      args,
      token: args.driver_token ?? null,
      clientId: args.client_id ?? null,
      current: !!args.app_setup || args.driver_token != null,
      device: args.device ?? null,
      origin: via === 'panel' ? 'printer' : `${via}:${who}`,
      key: via === 'bluetooth' ? who : null
    }
  }

  private otherKey = (d: Device, r: Known) => d.key !== null && r.key !== null && d.key !== r.key
  private sameClient = (d: Device, r: Known) => d.origin === r.origin && (d.clientId === null || r.clientId === null || d.clientId === r.clientId)
  private isOne = (d: Device, r: Known) => !this.otherKey(d, r) && (r.token ? d.token === r.token : this.sameClient(d, r))
  private resembles = (d: Device, r: Known) => this.isOne(d, r) || this.sameClient(d, r) || (d.via === 'bluetooth' && d.origin === r.origin) || (d.key !== null && d.key === r.key)
  private record = (d: Device): Known => ({ who: d.who, clientId: d.clientId, token: d.token, origin: d.origin, key: d.key, device: d.device })

  private get isLive (): boolean {
    const driver = this.doc.driver
    return !!driver && (driver.kind !== 'panel' || driver.claimed) && this.now - this.renewed <= LEASE
  }

  private holds (d: Device): boolean {
    const driver = this.doc.driver
    if (!driver || driver.kind === 'panel') return false
    return this.isOne(d, { who: '', clientId: driver.client_id, token: this.token, origin: this.origin!, key: this.key, device: null })
  }

  private holdsToken = (d: Device) => this.token !== null && d.token === this.token && !(d.key !== null && this.key !== null && d.key !== this.key)
  private isAllowed = (d: Device) => this.allowed.some(r => this.isOne(d, r))
  private keepsOut = (d: Device) => !!this.token || !!this.key || this.doc.driver?.kind === 'panel' || d.current

  private heldError () { return failure('held', 'another device is setting this printer up', { driver: this.driverSeen(null) }) }
  private askError (ask: Known | null) {
    return failure('ask_at_printer', 'somebody at the printer has to allow this device', ask
      ? { id: ask.id, expires_at: 1, expires_in: ask.until! - this.now }
      : { id: null, expires_at: null, expires_in: null })
  }

  /** Why this device may not change set-up now, or null. */
  private refusal (d: Device): Json {
    if (d.via === 'panel' || this.holds(d)) return null
    if (this.doc.state === 'complete') return null
    const gone = this.away.find(r => this.resembles(d, r))
    if (gone) return failure('turned_away', 'somebody at the printer said no', { id: gone.id })
    if (this.isLive) {
      if (this.keepsOut(d)) return this.heldError()
      if (!this.progressed) return null
    }
    if (this.progressed && !this.isAllowed(d)) return this.askError(null)
    return d.current ? this.heldError() : null
  }

  private setDriver (d: Device, kind: string, claimed: boolean) {
    this.doc.driver = { kind, client_id: d.clientId, since: 1, renewed: 1, claimed, device: kind === 'panel' ? null : d.device, person: null }
    this.origin = d.origin
    this.key = d.key
    this.renewed = this.now
    this.compare = null
  }

  private renew (d: Device) {
    if (d.key !== null) this.key = d.key
    if (d.origin !== this.origin) { this.origin = d.origin; this.compare = null }
    this.renewed = this.now
  }

  private newToken = () => `token-${++this.tokens}`

  private claim (d: Device, kind: string): Answer {
    const said = (error: Json, token: string | null = null): Answer => ({ status: 200, body: { ...this.envelope(d, error).body, ...(token ? { driver_token: token } : {}) } })
    const tokenFor = () => !d.current ? null : (d.token && [this.token, ...this.allowed.map(a => a.token)].includes(d.token) ? d.token : this.newToken())
    if (kind === 'panel') {
      this.pressed = true
      this.asking = null
      this.token = null
      this.setDriver(d, 'panel', true)
      this.onChange?.()
      return said(null)
    }
    if (this.holds(d)) {
      const token = tokenFor()
      this.doc.driver.kind = kind
      this.doc.driver.device ??= d.device
      this.token = token
      this.renew(d)
      return said(null, token)
    }
    if (this.doc.state !== 'complete') {
      const gone = this.away.find(r => this.resembles(d, r))
      if (gone) return said(failure('turned_away', 'somebody at the printer said no', { id: gone.id }))
    }
    if (this.isLive && this.keepsOut(d)) return said(this.heldError())
    if (this.doc.state !== 'complete' && this.progressed && !this.isAllowed(d)) {
      if (this.asking && this.resembles(d, this.asking)) {
        const token = this.isOne(d, this.asking) ? d.token : (this.asking.token = this.newToken())
        return said(this.askError(this.asking), token)
      }
      this.unanswered = this.unanswered.filter(r => r.until! > this.now)
      const paused = this.unanswered.find(r => this.resembles(d, r))
      if (paused) return said(failure('no_answer', 'nobody answered at the printer', { retry_in: paused.until! - this.now }))
      if (this.asking) return said(failure('busy', 'the printer is asking about another device', { op: 'ask', place: 1, retry_in: 5 }))
      const token = d.current ? this.newToken() : null
      this.asking = { ...this.record(d), token, surface: kind, id: 'ask_1', until: this.now + 60 }
      this.onChange?.()
      return said(this.askError(this.asking), token)
    }
    const token = tokenFor()
    this.setDriver(d, kind, true)
    this.token = token
    this.onChange?.()
    return said(null, token)
  }

  /** A write went through: this device is the one that sets up. */
  private took (d: Device) {
    this.compare = null
    if (this.doc.state === 'complete') return
    if (d.via === 'panel') { if (this.token === null) this.setDriver(d, 'panel', false); return }
    const kind = d.via === 'bluetooth' ? 'bluetooth' : d.via === 'hotspot' ? 'phone' : 'web'
    if (this.holds(d)) this.renew(d)
    else { this.token = null; this.setDriver(d, kind, false) }
    this.progressed = true
    if (!this.isAllowed(d)) this.allowed.push(this.record(d))
  }

  private advance () {
    const doc = this.doc
    for (;;) {
      doc.cursor = ORDER.find(step => doc.steps[step].status === 'pending') ?? 'finish'
      if (doc.cursor !== 'update') return
      if (doc.steps.network.internet === true && doc.steps.update.available && doc.clock.synced) return
      doc.steps.update.status = 'hidden'
    }
  }

  private open = (step: string) => ['done', 'skipped'].includes(this.doc.steps[step].status) || ORDER.find(s => this.doc.steps[s].status === 'pending') === step

  private setup (ask: Ask, path: string): Answer {
    const d = this.device(ask)
    const { args, via } = d
    if (via === 'bluetooth') this.heard[d.origin] = !!this.heard[d.origin] || d.current
    if (ask.method === 'GET') {
      if (path === '') return { status: 200, body: this.state(d) }
      if (path === 'options') return { status: 200, body: this.options }
      if (path === 'networks') return { status: 200, body: { ok: true, scanned_at: 1, ethernet: { present: false, carrier: false, address: null }, networks: this.networks } }
      return refused(404, 'Not Found')
    }
    if (this.undecided) return this.envelope(d, failure('aux_unavailable', 'setup state is not ready yet'))
    if (path === 'driver') return this.claim(d, via === 'bluetooth' ? 'bluetooth' : args.kind)
    if (path === 'clock') {
      if (via === 'lan') return refused(403, 'muon_setup: not allowed from lan')
      return this.envelope(d, this.refusal(d))
    }
    const screenOnly = ['press', 'driver/answer', 'driver/turn_away', 'reset'].includes(path) || (path === 'ready' && args.action !== 'skip')
    if (screenOnly && via !== 'panel') return refused(403, `muon_setup: not allowed from ${via}`)
    if (path === 'press') { this.press(); return this.envelope(d, null) }
    if (path === 'driver/answer') return this.answered(d)
    if (path === 'driver/compare') return this.comparison(d)
    if (path === 'driver/live') { const e = this.refusal(d) ?? (this.holds(d) ? null : this.heldError()); if (e) return this.envelope(d, e); this.renew(d); return { status: 200, body: { ok: true, error: null } } }
    if (path === 'driver/release') {
      if (!this.doc.driver) return this.envelope(d, null)
      if (!this.holds(d)) return this.envelope(d, this.isLive ? this.heldError() : null)
      this.doc.driver = null
      this.token = this.origin = this.key = null
      this.renewed = -Infinity
      this.compare = null
      this.onChange?.()
      return this.envelope(d, null)
    }
    return this.write(d, path)
  }

  private answered (d: Device): Answer {
    const { id, allow } = d.args
    if (this.asking && this.asking.id === id) {
      const ask = this.asking
      this.asking = null
      if (!allow) this.away.unshift({ ...ask, id: 'away_1' })
      else {
        this.pressed = true
        this.allowed.push(ask)
        this.token = ask.token
        this.doc.driver = { kind: ask.surface, client_id: ask.clientId, since: 1, renewed: 1, claimed: true, device: ask.device, person: null }
        this.origin = ask.origin
        this.key = ask.key
        this.renewed = this.now
      }
    } else {
      const gone = this.away.findIndex(r => r.id === id)
      if (gone < 0) return this.envelope(d, failure('invalid_step', 'this question is not open', { id }))
      if (allow) { this.pressed = true; this.allowed.push(...this.away.splice(gone, 1)) }
    }
    this.onChange?.()
    return this.envelope(d, null)
  }

  private comparison (d: Device): Answer {
    const error = this.refusal(d) ?? (this.holds(d) ? null : this.heldError())
    if (error) return this.envelope(d, error)
    if (!this.compares) return this.envelope(d, failure('compare_unavailable', 'this printer has nothing to compare'))
    const seal = this.doc.capabilities.psk_seal
    const pub = Buffer.from(seal.pub, 'base64url')
    if (d.args.id === undefined && d.args.number === undefined) {
      const number = Buffer.from(Array.from({ length: 16 }, (_, i) => 100 + i))
      this.compare = { id: 'cmp_1', number, code: null }
      this.onChange?.()
      return { status: 200, body: { ok: true, error: null, id: 'cmp_1', kid: seal.kid, pub: seal.pub, commit: b64(sha(LABEL, Buffer.from([0]), pub, number)) } }
    }
    if (!this.compare || this.compare.id !== d.args.id || this.compare.code) return this.envelope(d, failure('compare_over', 'this comparison is over, start a new one', { id: d.args.id }))
    const ends = d.via === 'bluetooth' ? Buffer.from(this.printerId + this.clientId, 'hex') : Buffer.alloc(0)
    const digest = sha(LABEL, Buffer.from([1]), pub, this.compare.number, Buffer.from(d.args.number, 'base64url'), ends)
    let bits = 0n
    for (const byte of digest.subarray(0, 5)) bits = bits << 8n | BigInt(byte)
    this.compare.code = Array.from({ length: 8 }, (_, i) => ALPHABET[Number(bits >> BigInt(35 - 5 * i) & 31n)]).join('')
    this.onChange?.()
    return { status: 200, body: { ok: true, error: null, id: 'cmp_1', number: b64(this.compare.number) } }
  }

  private write (d: Device, path: string): Answer {
    const doc = this.doc
    const { args } = d
    const steps = doc.steps
    const cancels = path.endsWith('/cancel')
    if (!cancels && typeof args.rev !== 'number') return refused(400, "muon_setup: 'rev' must be an integer")
    if (doc.state === 'complete' && ['language', 'goto', 'update'].includes(path)) return this.envelope(d, failure('invalid_step', 'setup is complete'))
    const error = this.refusal(d)
    if (error) return this.envelope(d, error)
    if (doc.op && !cancels) return this.envelope(d, failure('busy', `${doc.op.kind} is running`, { op: doc.op.kind }))
    if (!cancels && args.rev !== doc.rev) return this.envelope(d, failure('stale_rev', `rev ${args.rev} is stale; current is ${doc.rev}`, { current_rev: doc.rev }))
    const notOpen = (step: string) => doc.state !== 'complete' && !this.open(step)
      ? this.envelope(d, failure('invalid_step', `the ${step} step is not open`))
      : null
    const op = (kind: string, over: () => void, more: Json = {}) => {
      doc.op = { kind, id: 'op_1', started: 1, phase: null, progress: null, ...more }
      this.pendingOp = over
    }
    switch (path) {
      case 'language':
        steps.language = { status: 'done', value: args.code, source: d.via }
        break
      case 'network': {
        const no = notOpen('network')
        if (no) return no
        if (args.security === 'open' ? args.psk != null : typeof args.psk !== 'string' || args.psk.length < 8) return this.envelope(d, failure('invalid_network', 'the network details are not valid', { field: 'psk' }))
        Object.assign(steps.network, { ssid: args.ssid, status: 'pending', kind: null, addresses: [], hostname_local: null, internet: null, error: null, region_error: null })
        const fits = this.password === null || args.psk === this.password
        op('join', () => {
          if (!fits) {
            steps.network.error = failure('wrong_password', 'the network did not take the password', { ssid: args.ssid })
            doc.rev += 3
            return
          }
          Object.assign(steps.network, { kind: 'wifi', addresses: ['192.168.1.37'], hostname_local: 'Muon-mallow-8a7f.local', internet: true })
          // Saving, associating, authenticating, an address, the internet, the end: each is announced.
          doc.rev += 6
        }, { phase: 'saving', ssid: args.ssid })
        break
      }
      case 'region': {
        const no = notOpen('network')
        if (no) return no
        if (!this.options.region.countries.includes(args.country)) return this.envelope(d, failure('region_not_offered', `'${args.country}' is not offered on this printer`))
        op('region_apply', () => {
          Object.assign(steps.network, { region_confirmed: true, status: 'done' })
          doc.region.declared_country = args.country
          doc.rev++
          this.advance()
        }, { country: args.country })
        break
      }
      case 'name': {
        const no = notOpen('name')
        if (no) return no
        steps.name = { ...steps.name, status: 'done', value: args.name || doc.printer.name }
        doc.printer.name = steps.name.value
        doc.printer.display = `${steps.name.value} · 8A7F`
        break
      }
      case 'update':
        steps.update.status = 'skipped'
        break
      case 'remote': {
        const no = notOpen('remote')
        if (no) return no
        if (args.mode === 'cloud') {
          if (!doc.clock.synced) return this.envelope(d, failure('clock_unsynced', 'cloud linking needs a synced clock'))
          Object.assign(steps.remote, { mode: 'cloud', status: 'pending', link: { phase: 'connecting', account: '', linked: false } })
        } else Object.assign(steps.remote, { mode: args.mode, link: null, status: args.mode === 'local' ? 'done' : 'skipped' })
        break
      }
      case 'remote/cancel':
        Object.assign(steps.remote, { mode: null, link: null, status: 'pending' })
        break
      case 'network/cancel':
        doc.op = null
        this.pendingOp = null
        return this.envelope(d, null)
      case 'skip':
        if (!['network', 'update', 'remote', 'ready'].includes(args.step)) return this.envelope(d, failure('not_skippable', `${args.step} cannot be skipped`, { step: args.step }))
        if (!this.open(args.step)) return this.envelope(d, failure('invalid_step', `cannot skip '${args.step}' from here`, { step: args.step }))
        steps[args.step].status = 'skipped'
        break
      case 'ready': {
        const no = notOpen('ready')
        if (no) return no
        steps.ready.items.find((i: Json) => i.id === args.item).status = 'skipped'
        if (steps.ready.items.every((i: Json) => i.status !== 'pending')) steps.ready.status = 'skipped'
        break
      }
      case 'goto':
        if (!this.open(args.step)) return this.envelope(d, failure('invalid_step', `cannot go to '${args.step}' from here`, { step: args.step }))
        this.took(d)
        doc.cursor = args.step
        doc.rev++
        this.onChange?.()
        return this.envelope(d, null)
      case 'finish':
        if (steps.language.status !== 'done') return this.envelope(d, failure('required_steps_pending', 'language is not done', { steps: ['language'] }))
        for (const id of ORDER) if (steps[id].status === 'pending') steps[id].status = id === 'name' ? 'done' : 'skipped'
        doc.state = 'complete'
        doc.cursor = 'finish'
        doc.rev++
        doc.driver = null
        this.token = this.origin = this.key = null
        this.progressed = false
        this.allowed = []
        this.away = []
        this.onChange?.()
        return this.envelope(d, null)
      default:
        return refused(404, 'Not Found')
    }
    this.took(d)
    if (doc.state === 'new') doc.state = 'in_progress'
    doc.rev++
    if (!doc.op) this.advance()
    this.onChange?.()
    return this.envelope(d, null)
  }

  private envelope (d: Device, error: Json): Answer {
    return { status: 200, body: { ok: !error, error, state: this.state(d) } }
  }

  /** The driver as this device may see it: the page's own id only goes back to that page. */
  private driverSeen (d: Partial<Device> | null): Json {
    const driver = this.doc.driver
    if (!driver) return null
    const own = !!d && (this.holdsToken(d as Device) || (d.origin !== undefined && d.origin === this.origin))
    return { kind: driver.kind, client_id: own ? driver.client_id : null, since: 1, renewed: 1, device: driver.device, person: null, lapsed: !this.isLive }
  }

  /** The state as a device may see it. */
  state (d: Partial<Device>): Json {
    if (this.undecided) {
      return { ...copy(recording.document), rev: 1, state: 'complete', cursor: 'finish', printer: { name: null, display: null, hostname: null, fingerprint: null } }
    }
    const doc = copy(this.doc)
    doc.driver = this.driverSeen(d)
    doc.ask_first = this.doc.state !== 'complete' && this.progressed
    doc.ask = this.asking ? { id: this.asking.id, device: this.asking.device, person: null, code: null, expires_at: 1, expires_in: this.asking.until! - this.now } : null
    doc.turned_away = this.away.map(r => ({ id: r.id, device: r.device, person: null }))
    doc.needs_press = !this.pressed
    doc.nearby = this.compare?.code ? { code: this.compare.code } : null
    // Its screen shows no characters to a page that cannot compare them, and says so.
    if (this.compares && doc.state !== 'complete' && this.isLive && this.origin && this.heard[this.origin] === false) doc.nearby_reason = 'update_app'
    if (!this.compares) { delete doc.capabilities.psk_seal; delete doc.capabilities.compare_required }
    const link = doc.steps.remote.link
    if (link && d.via !== 'panel' && !this.holdsToken(d as Device)) { delete link.code; delete link.url }
    return doc
  }
}

/** What a page goes by, as the recording keeps it. */
export function brief (body: Json): Json {
  if (!body || typeof body !== 'object') return body
  if ('steps' in body) {
    const { network, remote, ready } = body.steps
    const pick = (from: Json, keys: string[]) => Object.fromEntries(keys.map(k => [k, from[k]]))
    return {
      ...pick(body, ['state', 'rev', 'cursor', 'driver', 'ask_first', 'ask', 'turned_away', 'needs_press', 'nearby', 'nearby_reason']),
      op: body.op && body.op.kind,
      name: body.printer.name,
      steps: Object.fromEntries(ORDER.map(k => [k, body.steps[k].status])),
      network: { ...pick(network, ['ssid', 'addresses', 'internet', 'region_confirmed']), error: network.error && network.error.code },
      link: remote.link,
      ready: Object.fromEntries(ready.items.map((i: Json) => [i.id, i.status]))
    }
  }
  return { ...body, ...(body.state && typeof body.state === 'object' ? { state: brief(body.state) } : {}) }
}
