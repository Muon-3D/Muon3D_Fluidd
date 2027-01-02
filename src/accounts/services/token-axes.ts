/**
 * The pure side of the API & tokens page (E04 §9.4, §10, §11): what a token can be limited to, how it reads in a
 * sentence, and how long it lasts. The ids are the console's (`pat_axes.rs`); the words are the page's.
 */
import { shortAgo } from './account-models'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export const TOKEN_APPS = [
  { id: 'control', label: `${PRODUCT_FULL}` },
  { id: 'slicer', label: 'Slicer' },
  { id: 'library', label: 'Library' },
  { id: 'app', label: 'Muon3D app' },
  { id: 'cli', label: 'CLI or script' }
] as const

export type TokenAppId = typeof TOKEN_APPS[number]['id']

// On older servers Accounts can issue these three permissions.
export const DEFAULT_GRANTABLE = ['files:read', 'files:write', 'account:read']

/** App suggestions never add a permission outside this session’s choices. */
export function permissionSources (apps: TokenAppId[], allowed: readonly string[]) {
  const presets: Record<TokenAppId, string[]> = {
    control: ['printers:read'],
    slicer: ['printers:read', 'files:write'],
    library: ['library:read'],
    app: ['printers:read'],
    cli: apps.length === 1 ? ['files:read'] : []
  }
  const sources: Record<string, string[]> = {}
  for (const app of TOKEN_APPS) {
    if (!apps.includes(app.id)) continue
    for (const id of presets[app.id]) {
      if (allowed.includes(id)) (sources[id] ??= []).push(app.label)
    }
  }
  return sources
}

export interface TokenPermission {
  id: string
  group: 'Printers' | 'Files' | 'Library' | 'Account'
  label: string
  help: string
  /** The verb phrase in the one-line summary. */
  verb: string
}

export const TOKEN_PERMISSIONS: readonly TokenPermission[] = [
  { id: 'printers:read', group: 'Printers', label: 'Read', help: 'Printers, status and camera', verb: 'read printers' },
  { id: 'printers:control', group: 'Printers', label: 'Control', help: 'Start, pause and cancel prints', verb: 'control printers' },
  { id: 'printers:share', group: 'Printers', label: 'Share', help: 'Invite and remove people', verb: 'share printers' },
  { id: 'files:read', group: 'Files', label: 'Read', help: 'List and download files', verb: 'read files' },
  { id: 'files:write', group: 'Files', label: 'Write', help: 'Upload and delete files', verb: 'write files' },
  { id: 'library:read', group: 'Library', label: 'Read', help: 'Your models and drafts', verb: 'read the Library' },
  { id: 'library:publish', group: 'Library', label: 'Publish', help: 'Publish to the Library', verb: 'publish to the Library' },
  { id: 'account:read', group: 'Account', label: 'Read', help: 'Your name and email', verb: 'read your account' }
]

export const TOKEN_GROUPS = ['Printers', 'Files', 'Library', 'Account'] as const

/** Permissions that need a fresh two-step code to make (the console's rule 3). */
export const STRONG_PERMISSIONS = ['printers:control', 'printers:share', 'files:write', 'library:publish'] as const

export const EXPIRY_CHOICES = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' }
] as const

/** Permissions a printer list narrows. */
const PRINTER_WRITES = ['printers:control', 'printers:share', 'files:write']
const PRINTER_SCOPED = ['printers:read', 'files:read', ...PRINTER_WRITES]

export function writesPrinters (permissions: readonly string[]): boolean {
  return permissions.some(p => PRINTER_WRITES.includes(p))
}

/** The console takes at most this many printers on one token. */
export const MAX_TOKEN_PRINTERS = 100

export function printerPickerApplies (permissions: readonly string[]): boolean {
  return permissions.some(p => PRINTER_SCOPED.includes(p))
}

/**
 * Why the printer choice cannot be sent, or ''. "Some printers" needs at least one, up to the cap; "all" with a write
 * permission is the printers owned now, which the console only takes up to the cap (`printer_ids_required`).
 */
export function printerChoiceError (mode: 'all' | 'some', chosen: number, owned: number, permissions: readonly string[]): string {
  if (!printerPickerApplies(permissions)) return ''
  if (mode === 'some') {
    if (chosen < 1) return 'Pick at least one printer.'
    if (chosen > MAX_TOKEN_PRINTERS) return `A token can name up to ${MAX_TOKEN_PRINTERS} printers.`
    return ''
  }
  if (writesPrinters(permissions) && owned > MAX_TOKEN_PRINTERS) {
    return `Name the printers this token may use: you have more than ${MAX_TOKEN_PRINTERS}.`
  }
  return ''
}

/** The segment that opens a days box. */
export const CUSTOM_EXPIRY = 'custom'

export const DEFAULT_EXPIRY_DAYS = 90
/** Maximum length of a custom, dated token. */
export const MAX_EXPIRY_DAYS = 365
export const NAME_MAX = 60

/** How long the old secret keeps working after a rotation: the console takes 0 to 168 hours. */
export const GRACE_DEFAULT_HOURS = 24
export const GRACE_MAX_HOURS = 168

export function graceError (hours: number): string {
  return Number.isInteger(hours) && hours >= 0 && hours <= GRACE_MAX_HOURS ? '' : `Enter a whole number of hours from 0 to ${GRACE_MAX_HOURS}.`
}

/** "Until 14:30 tomorrow" style line for the old secret, from the grace end the console gives in seconds. */
export function graceEndText (graceUntil: number | null | undefined, now: number = Date.now()): string {
  if (!graceUntil) return 'Stopped'
  const end = new Date(graceUntil * 1000)
  const time = end.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((new Date(end).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `Works until ${time} ${day}`
}

export interface TokenChoice {
  apps: TokenAppId[]
  permissions: string[]
}

export function permissionVerbs (ids: readonly string[]): string[] {
  return TOKEN_PERMISSIONS.filter(p => ids.includes(p.id)).map(p => p.verb)
}

/** "Works in Control and Slicer · can read printers and read files". */
export function summaryText (choice: TokenChoice): string {
  const apps = TOKEN_APPS.filter(a => choice.apps.includes(a.id)).map(a => a.label)
  const where = apps.length ? `Works in ${list(apps)}` : 'Works in no app yet'
  const verbs = permissionVerbs(choice.permissions)
  return `${where} · ${verbs.length ? `can ${list(verbs)}` : 'can do nothing yet'}`
}

function list (items: string[]): string {
  if (items.length < 2) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

export function validName (name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return 'Give the token a name.'
  if (trimmed.length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters or fewer.`
  return ''
}

/** The days a custom expiry means, or `null` when the text is not a whole number from 1 to the console's 365. */
export function customDays (text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d{1,3}$/.test(trimmed)) return null
  const days = Number(trimmed)
  return days >= 1 && days <= MAX_EXPIRY_DAYS ? days : null
}

export function customDaysError (text: string): string {
  return customDays(text) === null ? `Enter a whole number of days from 1 to ${MAX_EXPIRY_DAYS}.` : ''
}

export function canCreate (name: string, choice: TokenChoice): boolean {
  return !validName(name) && choice.apps.length > 0 && choice.permissions.length > 0
}

export function needsSecondFactor (permissions: readonly string[]): boolean {
  return permissions.some(p => (STRONG_PERMISSIONS as readonly string[]).includes(p))
}

/** "Ends 12 Mar 2027" from now plus the days. */
export function endsOn (days: number, now: number = Date.now()): string {
  return new Date(now + days * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export interface TokenRowLike {
  expires_at: number | null
  status?: string
  last_used_at?: number | null
}

/** "in 12 days", "tomorrow", "today", "Expired". The console gives seconds. */
export function expiryText (token: TokenRowLike, now: number = Date.now()): { text: string, soon: boolean } {
  if (token.status === 'expired') return { text: 'Expired', soon: false }
  if (token.expires_at == null) return { text: 'No end date', soon: true }
  const days = Math.ceil((token.expires_at * 1000 - now) / 86_400_000)
  if (days <= 0) return { text: 'Today', soon: true }
  if (days === 1) return { text: 'Tomorrow', soon: true }
  return { text: `In ${days} days`, soon: days <= 7 }
}

export function lastUsedText (token: TokenRowLike, now: number = Date.now()): string {
  return token.last_used_at ? shortAgo(token.last_used_at, now) : 'Never used'
}

/** What the "Try it" line calls: the printers list when the token can read printers, else the account. */
export function tryItCommand (permissions: readonly string[]): string {
  const path = permissions.includes('printers:read') || permissions.includes('files:read') ? '/v1/printers' : '/v1/me'
  return `curl https://api.muon3d.com${path} \\\n  -H "Authorization: Bearer $MUON_TOKEN"`
}
