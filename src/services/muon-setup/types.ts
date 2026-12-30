/**
 * The `muon_setup` state document and its write results, as the first-run
 * setup spec defines them (specs/m1-first-run-setup/02-setup-api.md §5-6 in
 * Muon-3D/OrcaSlicer, at 88643d7). The printer owns this state; the page only
 * renders it.
 */

export type SetupPhase = 'new' | 'in_progress' | 'complete'

/**
 * What `state` can carry on the wire: the three phases, plus `pending` while
 * the printer decides about a migration (Moonraker#98), and `unknown` when
 * Aux is down or setup is not configured. Neither is a phase to act on: the
 * page waits and asks again (KAN-1504). A future value is treated the same.
 */
export type SetupStateValue = SetupPhase | 'pending' | 'unknown'

/** Whether a state value is one the page can act on. Anything else means: ask again. */
export const isSettledPhase = (value: unknown): value is SetupPhase =>
  value === 'new' || value === 'in_progress' || value === 'complete'

/**
 * A printer that has not found out yet whether it is new says `complete`, with not one step done. A printer that is set up
 * has its language, so the two cannot be taken for each other.
 */
export const saysCompleteTooEarly = (doc: { state?: unknown, steps?: { language?: { status?: unknown } } }): boolean =>
  doc.state === 'complete' && doc.steps?.language?.status === 'pending'

/** A document whose `state` is a string the page cannot act on yet. */
export const isUndecidedState = (doc: unknown): boolean => {
  if (!doc || typeof doc !== 'object') return false
  const value = (doc as { state?: unknown }).state
  return typeof value === 'string' && (!isSettledPhase(value) || saysCompleteTooEarly(doc))
}

/** The printer is still finding out whether it is new: it is preparing, not failing. */
export const isPendingState = (doc: unknown): boolean =>
  !!doc && typeof doc === 'object' && (doc as { state?: unknown }).state === 'pending'

/** How long `complete` with a pending language is not believed, from the first such answer. */
export const COMPLETE_GRACE_MS = 15000

/** Whether `doc` is still undecided, `waitedMs` after the first `complete` with a pending language. */
export const isUndecidedAt = (doc: unknown, waitedMs: number): boolean =>
  isUndecidedState(doc) && !(waitedMs >= COMPLETE_GRACE_MS && saysCompleteTooEarly(doc as SetupState))

/** How often to ask again while the state is undecided. */
export const SETTLE_INTERVAL_MS = 2000
/** After this long undecided, ask less often. */
export const SETTLE_SLOW_AFTER_MS = 60000
export const SETTLE_SLOW_INTERVAL_MS = 5000
/** How long `unknown` or an unrecognised value may last before the error path. */
export const SETTLE_TIMEOUT_MS = 30000
/**
 * How long `pending` may last. Moonraker retries its migration every 3 s and
 * decides without Aux only after 600 s, so 12 minutes covers it.
 */
export const PENDING_TIMEOUT_MS = 12 * 60 * 1000

/** The poll interval for a state that has been undecided for `elapsedMs`. */
export const settleIntervalFor = (elapsedMs: number): number =>
  elapsedMs >= SETTLE_SLOW_AFTER_MS ? SETTLE_SLOW_INTERVAL_MS : SETTLE_INTERVAL_MS

/**
 * When to stop asking: `pending` gets PENDING_TIMEOUT_MS from the first
 * `pending`; anything else SETTLE_TIMEOUT_MS from the first undecided answer.
 * A `pending` that arrives during an `unknown` window switches to the longer one.
 */
export const settleDeadline = (undecidedSince: number, pendingSince: number | null): number =>
  pendingSince !== null ? pendingSince + PENDING_TIMEOUT_MS : undecidedSince + SETTLE_TIMEOUT_MS

export type StepId = 'language' | 'network' | 'name' | 'update' | 'remote' | 'ready'

export type Cursor = StepId | 'finish'

export type StepStatus = 'pending' | 'done' | 'skipped' | 'hidden'

/** `app` is the Muon3D phone app (KAN-399); `bluetooth` is phase 2. */
export type DriverKind = 'panel' | 'phone' | 'web' | 'app' | 'bluetooth'

export type OpKind = 'region_apply' | 'join' | 'update_install' | 'link' | 'ready_item'

export type JoinPhase = 'saving' | 'associating' | 'authenticating' | 'dhcp' | 'internet_check' | 'update_check'

export interface SetupError {
  code: string;
  message?: string;
  detail?: Record<string, unknown>;
  at_phase?: string;
}

export interface SetupDriver {
  kind: DriverKind;
  /** Only the page that sent it gets it back; null for every other reader. */
  client_id: string | null;
  since: number;
  renewed: number;
  lapsed: boolean;
  /** What it is: `iphone`, `windows`, … Absent before `capabilities.app_setup`. */
  device?: string | null;
  person?: string | null;
}

export interface SetupOp {
  kind: OpKind;
  id: string;
  started: number;
  phase?: JoinPhase | string | null;
  progress?: number | null;
  target?: string;
  /** The ready item's `id`, for `kind: ready_item`. */
  item?: string;
}

/** muon-link's `LinkPhase`, mirrored unchanged into `remote.link` (02 §5.9). */
export type LinkState =
  | { phase: 'unavailable' }
  | { phase: 'unlinked' }
  | { phase: 'connecting' }
  /** `code` and `url` go only to the page that sets the printer up. */
  | { phase: 'code', code?: string, expires_at: number, url?: string }
  | { phase: 'offer', account: string, authority: string, fingerprint: string }
  | { phase: 'linked', account: string, connected: boolean }
  | { phase: 'failed', message: string }

export interface ReadyItemState {
  id: string;
  status: 'pending' | 'done' | 'failed' | 'skipped' | 'hidden';
  error: SetupError | null;
}

export interface SetupSteps {
  language: { status: StepStatus, value: string | null, source: string | null };
  network: {
    status: StepStatus;
    kind: 'wifi' | 'ethernet' | null;
    ssid: string | null;
    addresses: string[];
    hostname_local: string | null;
    internet: boolean | 'portal' | null;
    error: SetupError | null;
    /** The owner confirmed the region after joining (02 §5.6a). */
    region_confirmed: boolean;
    /** A failed region apply, until the next apply or join clears it. */
    region_error: SetupError | null;
  };
  name: { status: StepStatus, value: string, derived: string };
  update: { status: StepStatus, current: string, available: string | null, error: SetupError | null };
  remote: {
    status: StepStatus;
    mode: 'local' | 'cloud' | 'later' | null;
    link: LinkState | null;
    error: SetupError | null;
  };
  ready: { status: StepStatus, items: ReadyItemState[] };
}

/**
 * Aux `GET /region` verbatim, plus the derived `market` (02 §6). `explanation`
 * is free English text for logs: never parse or show it.
 */
export interface SetupRegion {
  market: 'picker' | 'locked' | 'none';
  reason: string | null;
  explanation: string | null;
  declared_country: string | null;
  configuration: string | null;
  domain: string | null;
  surroundings: string | null;
  detected_country: string | null;
  basis: string | null;
  enforcement: string | null;
  locked: boolean;
  channels: number[];
}

export interface SetupState {
  version: number;
  rev: number;
  state: SetupStateValue;
  cursor: Cursor;
  driver: SetupDriver | null;
  op: SetupOp | null;
  printer: { name: string, display: string, hostname: string, fingerprint: string };
  hotspot: { up: boolean, ssid: string, clients: number, auto_off_at: number | null, address: string };
  clock: { synced: boolean, source: string, tz: string | null, tz_source: string | null };
  region: SetupRegion;
  capabilities: {
    ethernet: boolean, enterprise: boolean, cloud_link: boolean, self_hosted: boolean, bluetooth: boolean;
    /** The printer keeps one device at a time in charge of its set-up, and asks at its screen about a later one. */
    app_setup?: number;
    /** The version of the characters a person compares with the printer's screen (compare.ts). */
    compare_required?: number;
  };
  card_dismissed: boolean;
  steps: SetupSteps;
  /**
   * A phone or page connecting over Bluetooth, with the code its latest
   * request carried (ADR 0032 D7; Moonraker#30). Null 20 s after the last
   * such request, and once setup is complete. Absent before Moonraker#30.
   */
  nearby?: { code: string } | null;
  /** Nobody has pressed the printer's knob since it was new. Until then only its set-up answers, also once that is done. */
  needs_press?: boolean;
  /** Another device waits for a yes at the printer's screen. */
  ask?: { id: string, device: string | null, person: string | null, expires_in: number } | null;
}

/** What every write answers with (02 §5), whatever the domain outcome. */
export interface SetupResult {
  ok: boolean;
  error: SetupError | null;
  state: SetupState | null;
  /** From a claim: says who this page is, whichever way it comes from next. */
  driver_token?: string;
}

export type Security = 'open' | 'owe' | 'wep' | 'wpa2' | 'wpa3' | 'wpa2_wpa3' | 'enterprise'

/** No network carries a country suggestion: the region is confirmed after joining (02 §5.5). */
export interface SetupNetwork {
  ssid: string;
  security: Security;
  signal: number;
  band: string;
  channel: number;
  bssids: number;
  saved: boolean;
  in_use: boolean;
  supported: boolean;
  channel_permitted: boolean;
}

export interface NetworksResult {
  ok: boolean;
  error?: SetupError | null;
  scanned_at: number;
  ethernet: { present: boolean, carrier: boolean, address: string | null };
  networks: SetupNetwork[];
}

export interface SetupOptions {
  languages: Array<{ code: string, endonym: string }>;
  /** Aux `GET /region/options`, passed through unchanged (02 §5.2). */
  region: { countries: string[], preselect: string | null, basis: string | null, locked: boolean };
  timezones?: string[];
  ready_manifest: { version: number, items: Array<Record<string, unknown>> };
}
