/**
 * Pure domain models & formatters for the account pages on `accounts.muon3d.com`
 * (V3-SPEC §6, E04-SPEC). Zero Vue / Vuetify / store dependencies.
 */
import { currentReading, lastReading, readingState } from '@/util/last-reading'
import { buildYear, type YearDay } from '@/services/history/year'
import { slugForCloudPrinter } from '@/services/printer-pages/slug'
import { CONTROL_URL } from './links'
import type {
  AccountActivityResponse,
  AccountConnectedApp,
  AccountEventItem,
  AccountMe,
  AccountPrinter,
  AccountSession,
  PrinterJob
} from './account-api'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export { initials as initialsOf } from '../../services/suite/header'

export function epochSeconds (value: number | string | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value) {
    const ms = Date.parse(value)
    if (Number.isFinite(ms)) return Math.floor(ms / 1000)
  }
  return null
}

export function dayText (seconds: number, now: number = Date.now()): string {
  const d = new Date(seconds * 1000)
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`
}

export function fullDateText (seconds: number): string {
  const d = new Date(seconds * 1000)
  return `${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`
}

export function monthYearText (seconds: number): string {
  const d = new Date(seconds * 1000)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** E04-SPEC 3.3.3: "Now", "6 min ago", "2 h ago", "Yesterday", "3 days ago", "12 Nov". */
export function shortAgo (seconds: number | string | null | undefined, now: number = Date.now()): string {
  const ts = epochSeconds(seconds)
  if (!ts) return 'Not yet'
  const diffSec = Math.max(0, Math.floor(now / 1000) - ts)
  if (diffSec < 120) return 'Now'
  const minutes = Math.round(diffSec / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const d = new Date(ts * 1000)
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday'
  }
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} days ago`
  return dayText(ts, now)
}

/* ---------------- Security check-up (E04-SPEC 3.4, frame 6.1 & 12.2′) ---------------- */

export interface CheckupStep {
  id: 'verify' | 'passkey' | 'second'
  label: string
  nextText: string
  actionLabel: string
  done: boolean
}

export interface CheckupSummary {
  done: 0 | 1 | 2 | 3
  steps: CheckupStep[]
  next: CheckupStep | null
  note: string | null
}

export function checkup (me: AccountMe): CheckupSummary {
  const signIn = me.sign_in ?? { password: Boolean(me.account.has_password), passkeys: 0, identities: [], two_step: Boolean(me.account.two_step) }
  const verified = me.email_verified ?? me.account.email_verified ?? true
  const hasPasskey = signIn.passkeys >= 1
  const hasSecond = signIn.passkeys >= 2 || (signIn.passkeys >= 1 && (signIn.two_step || signIn.identities.length >= 1))

  const steps: CheckupStep[] = [
    { id: 'verify', label: 'Verify your email', nextText: 'Verify your email', actionLabel: 'Resend the email', done: verified },
    { id: 'passkey', label: 'Add a passkey', nextText: 'Add a passkey', actionLabel: 'Add a passkey', done: hasPasskey },
    { id: 'second', label: 'A second way in', nextText: 'Add a second passkey', actionLabel: 'Add a passkey', done: hasSecond }
  ]

  const done = steps.filter(s => s.done).length as 0 | 1 | 2 | 3
  const next = steps.find(s => !s.done) ?? null
  const note = me.passkey_prompt === 'hidden' && !hasPasskey
    ? 'You can add a passkey here even when there’s no prompt at sign-in.'
    : null

  return { done, steps, next, note }
}

/* ---------------- Printers (E04-SPEC 3.3 & 4, frames 6.1, 6.1″, 6.5) ---------------- */

export type PrinterPillKind = 'printing' | 'paused' | 'idle' | 'error' | 'offline' | 'unknown'

export interface PrinterDisplayRow {
  id: string
  name: string
  shared: boolean
  shareId?: string
  sharedBy: string | null
  role: 'operator' | 'viewer'
  online: boolean
  pill: PrinterPillKind
  hasJobState: boolean
  hasConnection: boolean
  percent: number | null
  leftSeconds: number | null
  observedAt: number
  subLine: string
  note: string
  /** "Shared by {x} · can print" for a shared printer, else ''. Never a live state. */
  shareLine: string
  connIcon: 'users' | 'cloud-off' | 'wifi' | 'bluetooth' | 'cloud'
  connLabel: string
  connTitle: string
  connKind: 'lan' | 'cloud' | 'ble' | 'shared' | 'offline'
  lastUsedText: string
  lastUsedSort: number
  sinceText: string
  sinceSort: number
  sharedWithText: string
  controlHref: string
}

export function printerControlUrl (printer: Pick<AccountPrinter, 'id' | 'name'>): string {
  return `${CONTROL_URL}/${slugForCloudPrinter({ id: printer.id, name: printer.name })}`
}

function jobName (filename: string | null | undefined): string {
  const base = (filename || '').split(/[\\/]/).pop() || ''
  return base.replace(/\.(gcode|gco|g)$/i, '').trim() || 'A print'
}

// Estimate from the same snapshot as the progress bar. Early prints have too little history.
function jobLeftSeconds (job: PrinterJob, now: number): number | null {
  const progress = job.progress ?? 0
  const printed = job.print_duration ?? 0
  if (progress < 0.02 || progress >= 1 || printed <= 0) return null
  const age = job.read_at && job.state === 'printing' ? Math.max(0, now / 1000 - job.read_at) : 0
  const seconds = Math.round(printed * (1 - progress) / progress - age)
  return seconds > 0 && Number.isFinite(new Date(now + seconds * 1000).getTime()) ? seconds : null
}

export function doneClock (seconds: number, now: number): string {
  const date = new Date(now + seconds * 1000)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function formatPrinterRow (printer: AccountPrinter, now: number = Date.now()): PrinterDisplayRow {
  const shared = Boolean(printer.shared)
  const online = printer.online !== false
  const role: 'operator' | 'viewer' = printer.role === 'viewer' ? 'viewer' : 'operator'
  const sharedBy = printer.sharer?.display_name || printer.shared_by || 'Someone'

  // Only use the list response. A connection alone says nothing about the print job.
  const job = printer.job
  const hasJobState = Boolean(job && ['printing', 'paused', 'standby', 'complete', 'cancelled', 'error'].includes(job.state))
  let pill: PrinterPillKind = online ? 'idle' : 'offline'
  let leftSeconds: number | null = null
  let percent: number | null = null
  let subLine = 'Ready'
  let note = ''

  const at = typeof job?.read_at === 'number' ? job.read_at * 1000 : undefined
  const kind = readingState(job?.state)
  if (kind && (!online || !currentReading(at, now))) {
    pill = online ? 'unknown' : 'offline'
    subLine = lastReading(kind, job?.progress, at, now)
    note = subLine
  } else if (shared && !online) {
    subLine = `Shared by ${sharedBy} · not answering`
    note = printer.last_seen ? `seen ${shortAgo(printer.last_seen, now).toLowerCase()}` : ''
  } else if (!online) {
    subLine = 'Not answering'
    note = printer.last_seen ? `seen ${shortAgo(printer.last_seen, now).toLowerCase()}` : ''
  } else if (job && (job.state === 'printing' || job.state === 'paused')) {
    pill = job.state
    leftSeconds = jobLeftSeconds(job, now)
    const progress = job.progress
    percent = typeof progress === 'number' && progress >= 0 && progress <= 1 ? Math.round(progress * 100) : null
    subLine = jobName(job.filename)
    if (percent !== null) subLine += ` · ${percent}%`
    if (pill === 'paused') subLine += ' · paused'
    else if (leftSeconds !== null) subLine += ` · done ${doneClock(leftSeconds, now)}`
  } else if (job?.state === 'error') {
    pill = 'error'
    subLine = `${jobName(job.filename)} · stopped with an error`
  } else if (shared) {
    subLine = role === 'viewer' ? `Shared by ${sharedBy} · can watch` : `Shared by ${sharedBy} · can print`
  }
  const shareLine = shared ? `Shared by ${sharedBy} · ${role === 'viewer' ? 'can watch' : 'can print'}` : ''

  let connIcon: PrinterDisplayRow['connIcon'] = 'cloud'
  let connLabel = 'Cloud'
  let connTitle = 'Through the Muon3D relay, from anywhere'
  let connKind: PrinterDisplayRow['connKind'] = 'cloud'

  if (shared && !online) {
    connIcon = 'users'
    connLabel = 'Shared with you'
    connTitle = `Shared by ${sharedBy} · not answering right now`
    connKind = 'shared'
  } else if (shared) {
    connIcon = 'users'
    connLabel = 'Shared with you'
    connTitle = `Shared by ${sharedBy} through the cloud`
    connKind = 'shared'
  } else if (!online) {
    connIcon = 'cloud-off'
    connLabel = 'Cloud · offline'
    connTitle = 'Not answering on any path right now'
    connKind = 'offline'
  } else if (printer.last_route === 'lan') {
    connIcon = 'wifi'
    connLabel = 'Wi-Fi'
    connTitle = `${PRODUCT_FULL} last reached it directly on its network`
    connKind = 'lan'
  } else if (printer.last_route === 'ble') {
    connIcon = 'bluetooth'
    connLabel = 'Bluetooth'
    connTitle = `${PRODUCT_FULL} last reached it over Bluetooth`
    connKind = 'ble'
  }

  const lastUsedTs = printer.last_used_at ?? null
  const lastUsedText = lastUsedTs ? shortAgo(lastUsedTs, now) : 'Not yet'
  const sinceText = shared
    ? `Shared by ${sharedBy}`
    : printer.linked_at
      ? `Yours since ${dayText(printer.linked_at, now)}`
      : 'Yours'

  let sharedWithText = 'nobody'
  if (shared) {
    sharedWithText = role === 'viewer' ? 'you · can watch' : 'you · can print'
  } else if (typeof printer.share_count === 'number' && printer.share_count > 0) {
    sharedWithText = printer.share_count === 1 ? '1 person' : `${printer.share_count} people`
  }

  return {
    id: printer.id,
    name: printer.name,
    shared,
    shareId: printer.share_id,
    sharedBy: shared ? sharedBy : null,
    role,
    online,
    pill,
    hasJobState,
    hasConnection: shared || (online ? Boolean(printer.last_route) : hasJobState),
    percent,
    leftSeconds,
    observedAt: now,
    subLine,
    note,
    shareLine,
    connIcon,
    connLabel,
    connTitle,
    connKind,
    lastUsedText,
    lastUsedSort: lastUsedTs ?? 0,
    sinceText,
    sinceSort: printer.linked_at ?? 0,
    sharedWithText,
    controlHref: printerControlUrl(printer)
  }
}

const STATE_RANK: Record<PrinterPillKind, number> = {
  printing: 0,
  paused: 1,
  error: 2,
  idle: 3,
  offline: 4,
  unknown: 5
}

export function sortPrinterRows (
  rows: PrinterDisplayRow[],
  sort: 'last_used' | 'name' | 'state' | 'since' = 'last_used'
): PrinterDisplayRow[] {
  return [...rows].sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name)
    if (sort === 'since') return b.sinceSort - a.sinceSort || a.name.localeCompare(b.name)
    if (sort === 'state') return STATE_RANK[a.pill] - STATE_RANK[b.pill] || a.name.localeCompare(b.name)
    // Default (last_used / Overview): printing, paused, last_used desc, name A-Z
    const prA = a.pill === 'printing' ? 0 : a.pill === 'paused' ? 1 : 2
    const prB = b.pill === 'printing' ? 0 : b.pill === 'paused' ? 1 : 2
    if (prA !== prB) return prA - prB
    if (b.lastUsedSort !== a.lastUsedSort) return b.lastUsedSort - a.lastUsedSort
    return a.name.localeCompare(b.name)
  })
}

/* ---------------- Spool (E04-SPEC 3.6, frame 6.1) ---------------- */

export interface SpoolDay extends YearDay {
  by_printer: Array<{ printer_id: string, prints: number, print_seconds: number }>
}

export interface SpoolModel {
  days: SpoolDay[]
  weeks: number
  totalHours: number
  totalPrints: number
  activeDays: number
  busiest: { id: string, name: string, hours: number } | null
  empty: boolean
  printers: Array<{ id: string, name: string }>
}

export function mapActivityToSpool (
  activity: AccountActivityResponse | null,
  filterPrinterId: string | null = null,
  now: Date = new Date()
): SpoolModel {
  const year = buildYear([], now)
  const serverByDay = new Map((activity?.days ?? []).map(d => [d.day, d]))
  const printers = activity?.printers ?? []

  let totalSeconds = 0
  let totalPrints = 0
  let activeDays = 0

  const days: SpoolDay[] = year.days.map(base => {
    const found = serverByDay.get(base.key)
    if (!found) {
      return { ...base, by_printer: [] }
    }
    if (filterPrinterId) {
      const entry = (found.by_printer ?? []).find(p => p.printer_id === filterPrinterId)
      const printSeconds = entry?.print_seconds ?? 0
      const prints = entry?.prints ?? 0
      if (prints > 0 || printSeconds > 0) {
        totalSeconds += printSeconds
        totalPrints += prints
        activeDays++
      }
      return {
        ...base,
        n: prints,
        hours: printSeconds / 3600,
        by_printer: entry ? [entry] : []
      }
    }
    if (found.prints > 0 || found.print_seconds > 0) {
      totalSeconds += found.print_seconds
      totalPrints += found.prints
      activeDays++
    }
    return {
      ...base,
      n: found.prints,
      hours: found.print_seconds / 3600,
      by_printer: found.by_printer ?? []
    }
  })

  let busiest: SpoolModel['busiest'] = null
  if (!filterPrinterId && activity?.totals?.busiest) {
    const b = activity.totals.busiest
    const name = printers.find(p => p.id === b.printer_id)?.name ?? b.printer_id
    busiest = { id: b.printer_id, name, hours: Math.round(b.print_seconds / 3600) }
  }

  return {
    days,
    weeks: year.weeks,
    totalHours: Math.round(totalSeconds / 3600),
    totalPrints,
    activeDays,
    busiest,
    empty: !activity || activity.days.length === 0,
    printers
  }
}

/* ---------------- Activity & Sign-ins (E04-SPEC 3.5 & 3.7) ---------------- */

const CLIENTS: Record<string, string> = {
  control: `${PRODUCT_FULL}`,
  fluidd: `${PRODUCT_FULL}`,
  slicer: 'the slicer',
  library: 'the Library',
  models: 'the Library',
  app: 'the Muon3D app',
  accounts: 'your account'
}

const METHODS: Record<string, string> = {
  passkey: 'a passkey',
  password: 'a password',
  magic_link: 'an emailed link',
  google: 'Google',
  apple: 'Apple',
  github: 'GitHub',
  microsoft: 'Microsoft'
}

const PROVIDERS: Record<string, string> = {
  google: 'Google',
  apple: 'Apple',
  github: 'GitHub',
  microsoft: 'Microsoft'
}

export function providerDisplayName (provider: string): string {
  return PROVIDERS[provider] ?? (provider ? provider[0].toUpperCase() + provider.slice(1) : 'Provider')
}

export function inferDeviceIcon (label: string): 'monitor' | 'laptop' | 'smartphone' | 'usb' | 'key-round' {
  if (/iphone|android|phone|app/i.test(label)) return 'smartphone'
  if (/mac|book/i.test(label)) return 'laptop'
  if (/security key|yubikey/i.test(label)) return 'usb'
  if (/windows|pc|linux|chrome|edge|firefox|safari/i.test(label)) return 'monitor'
  return 'key-round'
}

export interface FormattedActivity {
  id: string
  icon: string
  sentence: string
  detail: string
  timeText: string
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

export function formatActivityEvent (
  event: AccountEventItem,
  printerName: (id: string) => string = id => id,
  now: number = Date.now()
): FormattedActivity | null {
  const d = event.detail ?? {}
  const device = event.device || str(d.device)
  const place = event.place || str(d.place)
  const devicePlace = [device, place].filter(Boolean).join(' · ')
  const pName = str(d.printer) || (str(d.printer_id) ? printerName(str(d.printer_id)) : 'A printer')
  const timeText = shortAgo(event.at, now)

  switch (event.kind) {
    case 'sign_in': {
      const client = CLIENTS[str(d.client)] || str(d.client)
      const method = METHODS[str(d.method)] || str(d.method)
      const sentence = client && method
        ? `Signed in to ${client} with ${method}`
        : method
          ? `Signed in with ${method}`
          : 'Signed in'
      return { id: event.id, icon: 'key-round', sentence, detail: devicePlace, timeText }
    }
    case 'passkey_added':
      return { id: event.id, icon: 'key-round', sentence: `Added a passkey: ${str(d.name) || 'Passkey'}`, detail: device, timeText }
    case 'passkey_removed':
      return { id: event.id, icon: 'key-round', sentence: `Removed a passkey: ${str(d.name) || 'Passkey'}`, detail: device, timeText }
    case 'passkey_renamed':
      return { id: event.id, icon: 'key-round', sentence: `Renamed a passkey: ${str(d.name) || 'Passkey'}`, detail: device, timeText }
    case 'password_changed':
    case 'password_reset':
      return { id: event.id, icon: 'lock', sentence: 'Changed your password', detail: device, timeText }
    case 'two_step_on':
      return { id: event.id, icon: 'shield', sentence: 'Turned on two-step verification', detail: device, timeText }
    case 'two_step_off':
      return { id: event.id, icon: 'shield', sentence: 'Turned off two-step verification', detail: device, timeText }
    case 'identity_linked':
      return { id: event.id, icon: 'link', sentence: `Linked ${providerDisplayName(str(d.provider))}`, detail: str(d.account), timeText }
    case 'identity_unlinked':
      return { id: event.id, icon: 'link', sentence: `Unlinked ${providerDisplayName(str(d.provider))}`, detail: str(d.account), timeText }
    case 'email_links_on':
      return { id: event.id, icon: 'mail', sentence: 'Turned on emailed sign-in links', detail: device, timeText }
    case 'email_links_off':
      return { id: event.id, icon: 'mail', sentence: 'Turned off emailed sign-in links', detail: device, timeText }
    case 'printer_linked':
      return { id: event.id, icon: 'printer', sentence: `${pName} added to your account`, detail: 'Linked at the printer', timeText }
    case 'printer_unlinked':
      return { id: event.id, icon: 'printer', sentence: `${pName} removed from your account`, detail: device, timeText }
    case 'printer_shared':
      return { id: event.id, icon: 'share-2', sentence: `Shared ${pName} with ${str(d.email)}`, detail: d.role === 'viewer' ? 'Can watch' : 'Can print', timeText }
    case 'share_ended':
    case 'printer_unshared':
      return { id: event.id, icon: 'share-2', sentence: `Stopped sharing ${pName} with ${str(d.email)}`, detail: '', timeText }
    case 'signed_out_everywhere':
      return { id: event.id, icon: 'log-out', sentence: 'Signed out everywhere else', detail: typeof d.ended === 'number' ? `${d.ended} devices` : '', timeText }
    case 'device_signed_out':
      return { id: event.id, icon: 'log-out', sentence: `Signed out ${str(d.device) || 'a device'}`, detail: '', timeText }
    case 'token_created':
      return { id: event.id, icon: 'code-xml', sentence: `Created a token: ${str(d.name) || 'Token'}`, detail: str(d.summary), timeText }
    case 'token_rotated':
      return { id: event.id, icon: 'rotate-cw', sentence: `Rotated a token: ${str(d.name) || 'Token'}`, detail: str(d.summary), timeText }
    case 'token_revoked':
      return { id: event.id, icon: 'code-xml', sentence: `Revoked a token: ${str(d.name) || 'Token'}`, detail: '', timeText }
    case 'remembered_forgotten':
      return { id: event.id, icon: 'log-out', sentence: `Forgot this account on ${str(d.label) || str(d.device) || 'a device'}`, detail: '', timeText }
    case 'export_requested':
      return { id: event.id, icon: 'download', sentence: 'Asked for a copy of your data', detail: '', timeText }
    case 'export_downloaded':
      return { id: event.id, icon: 'download', sentence: 'Downloaded your data', detail: '', timeText }
    case 'app_disconnected':
      return { id: event.id, icon: 'blocks', sentence: `Disconnected ${str(d.app) || 'an app'}`, detail: '', timeText }
    case 'deletion_requested':
      return { id: event.id, icon: 'trash-2', sentence: 'Asked to delete your account', detail: '', timeText }
    case 'deletion_cancelled':
      return { id: event.id, icon: 'trash-2', sentence: 'Kept your account', detail: '', timeText }
    default:
      // E04 SPEC 3.7: kinds this page does not know are skipped, never shown raw.
      return null
  }
}

export interface RecentSignInRow {
  id: string
  icon: 'monitor' | 'laptop' | 'smartphone'
  device: string
  meta: string
}

export function extractRecentSignIns (events: AccountEventItem[], now: number = Date.now()): RecentSignInRow[] {
  return events
    .filter(e => e.kind === 'sign_in')
    .slice(0, 3)
    .map(e => {
      const device = e.device || str(e.detail?.device) || 'Web browser'
      const place = e.place || str(e.detail?.place)
      const ago = shortAgo(e.at, now)
      const rawIcon = inferDeviceIcon(device)
      const icon: RecentSignInRow['icon'] = rawIcon === 'smartphone' ? 'smartphone' : rawIcon === 'laptop' ? 'laptop' : 'monitor'
      return {
        id: e.id,
        icon,
        device,
        meta: place ? `${place} · ${ago}` : ago
      }
    })
}

/* ---------------- Devices & sessions (E04-SPEC 6, frame 6.3) ---------------- */

export interface DeviceSessionRow {
  id: string
  device: string
  browserOrApp: string
  place: string
  lastActive: string
  current: boolean
  lastUsedSort: number
}

const OS_NAME_MAP: Record<string, string> = {
  windows: 'Windows PC',
  macos: 'Mac',
  'mac os': 'Mac',
  'a mac': 'Mac',
  ios: 'iPhone',
  'an iphone': 'iPhone',
  ipados: 'iPad',
  'an ipad': 'iPad',
  android: 'Android phone',
  linux: 'Linux PC',
  chromeos: 'Chromebook'
}

export function splitDeviceLabel (session: AccountSession): { device: string, browserOrApp: string } {
  if (session.kind === 'app') {
    return { device: session.device || 'Phone', browserOrApp: 'Muon3D app' }
  }
  const label = (session.device_label || '').trim()
  if (label) {
    const match = /^(.+?)\s+on\s+(.+)$/i.exec(label)
    if (match) {
      const browser = match[1].trim()
      const rawOs = match[2].trim()
      const mapped = OS_NAME_MAP[rawOs.toLowerCase()] ?? rawOs
      return { device: mapped, browserOrApp: browser }
    }
    return { device: label, browserOrApp: session.client_id ? (CLIENTS[session.client_id] || session.client_id) : 'Web browser' }
  }
  if (session.device && session.device !== 'Web browser' && session.device !== 'Unnamed device') {
    return { device: session.device, browserOrApp: session.client_id ? (CLIENTS[session.client_id] || session.client_id) : 'Muon3D app' }
  }
  return { device: 'Unknown device', browserOrApp: '—' }
}

export function groupSessionsToDevices (sessions: AccountSession[], now: number = Date.now()): DeviceSessionRow[] {
  const byRoot = new Map<string, { session: AccountSession, current: boolean, lastUsed: number }>()
  const ordered = [...sessions].sort((a, b) => (a.kind === 'browser' ? 0 : 1) - (b.kind === 'browser' ? 0 : 1) || a.created_at - b.created_at)

  for (const s of ordered) {
    const root = s.parent_id || s.id
    const existing = byRoot.get(root)
    const used = s.last_used_at ?? s.created_at
    if (existing) {
      existing.current = existing.current || s.current
      existing.lastUsed = Math.max(existing.lastUsed, used)
    } else {
      byRoot.set(root, { session: s, current: s.current, lastUsed: used })
    }
  }

  const rows: DeviceSessionRow[] = [...byRoot.values()].map(({ session, current, lastUsed }) => {
    const { device, browserOrApp } = splitDeviceLabel(session)
    const diffSec = Math.max(0, Math.floor(now / 1000) - lastUsed)
    const lastActive = current || diffSec < 120 ? 'Active now' : shortAgo(lastUsed, now)
    return {
      id: session.id,
      device,
      browserOrApp,
      place: session.place || '—',
      lastActive,
      current,
      lastUsedSort: lastUsed
    }
  })

  return rows.sort((a, b) => Number(b.current) - Number(a.current) || b.lastUsedSort - a.lastUsedSort)
}

/* ---------------- Connected apps (E04-SPEC 7, frames 6.4a & 6.4b) ---------------- */

export const FIRST_PARTY_CLIENT_IDS = new Set([
  'fluidd', 'control', 'slicer', 'models', 'library', 'app', 'admin', 'fleet', 'observe', 'accounts'
])

/** Rule from Jack (30 Nov, R-007): Muon3D's own apps can never be revoked and never appear here. */
export function filterExternalApps (apps: AccountConnectedApp[]): AccountConnectedApp[] {
  return apps.filter(app => !app.first_party && !FIRST_PARTY_CLIENT_IDS.has(app.client_id.toLowerCase()))
}

export function appMonogram (name: string | null | undefined): string {
  const words = (name || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '??'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

export function describeAppScopes (scopes: string[]): string[] {
  const out: string[] = []
  const add = (line: string) => { if (!out.includes(line)) out.push(line) }
  for (const scope of scopes) {
    switch (scope) {
      case 'printers:read': add('See your printers and whether each one is busy'); break
      case 'printers:queue':
      case 'printers:control':
      case 'printers:estop': add('Start, pause and cancel prints'); break
      case 'printers:files': add('Upload and delete files on your printers'); break
      case 'printers:camera': add("See your printers' cameras"); break
      case 'library:read': add('See your Library models and drafts'); break
      case 'library:write':
      case 'library:publish': add('Publish and update models in your Library'); break
      case 'design:read':
      case 'design:write':
      case 'design:export': add('Open, change and export your designs'); break
      case 'slicer:run': add('Slice models for you'); break
      case 'account:read':
      case 'openid':
      case 'email':
      case 'profile': add('See your name and email'); break
      default: add(`Use “${scope}”`)
    }
  }
  return out
}

export function cantDoList (scopes: string[]): string[] {
  const out = [
    'See your password, passkeys or other apps',
    'Change who your printers are shared with'
  ]
  if (!scopes.some(s => ['printers:queue', 'printers:control', 'printers:estop'].includes(s))) {
    out.push('Start or stop a print')
  }
  if (!scopes.some(s => ['library:read', 'library:write', 'library:publish'].includes(s))) {
    out.push('See your Library drafts')
  }
  return out
}
