/**
 * The signature of a failure: `<Area>: <what> @ <file>` (E07 SPEC 5.1.2). The console groups reports by it, so it
 * holds no path, line, column, id or number: a message's digits become `N`, a file is its bare name and a production
 * chunk's content hash is dropped.
 */
import { redact } from './redact'
import { SIGNATURE_WORDS } from './vocabulary'

export const MAX_ERROR_CHARS = 2000
export const MAX_SIGNATURE_CHARS = 256
const STACK_LINES = 8

const KNOWN: Array<[RegExp, string]> = [
  [/CONTEXT_LOST_WEBGL/, 'WebGL context lost']
]

function partsOf (err: unknown): { name: string, message: string, stack: string } {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown, message?: unknown, stack?: unknown }
    return {
      name: typeof e.name === 'string' && e.name ? e.name : 'Error',
      message: typeof e.message === 'string' ? e.message : '',
      stack: typeof e.stack === 'string' ? e.stack : ''
    }
  }
  return { name: 'Error', message: err === undefined || err === null ? '' : String(err), stack: '' }
}

function frames (stack: string): string[] {
  return stack.split('\n').map(l => l.trim()).filter(l => /^at\s/.test(l) || /@\S+:\d+:\d+$/.test(l))
}

/** The bare file name of the first frame that is Control's own code, or `unknown`. */
export function topFrameFile (stack: string): string {
  for (const frame of frames(stack)) {
    // Test files and dependencies are not Control's own code, whatever the OS path looks like (`/home/runner/work/...` or `C:\...`).
    if (/node_modules|__tests__|\.(?:spec|test)\.[cm]?[jt]sx?(?::|\)|$)/i.test(frame.replace(/\\/g, '/'))) continue
    const m = /(?:^|[\s(@])((?:[a-z]+:\/\/)?[^\s()@]*\/(src|assets)\/[^\s()]*?)(?::\d+)*\)?$/i.exec(frame)
    if (!m) continue
    const path = m[1].split(/[?#]/)[0]
    let file = path.slice(path.lastIndexOf('/') + 1)
    if (m[2] === 'assets') file = file.replace(/-[A-Za-z0-9_-]{8}(?=\.m?js$)/, '')
    if (file) return file
  }
  return 'unknown'
}

const EXTENSIONS = String.raw`gcode|g|stl|3mf|cfg|step|stp|obj|ufp|bgcode|txt|log|json|zip`
// A path under /home or a gcodes folder, taken through to the file extension even when a name has spaces in it.
const SPACED_PATH = new RegExp(String.raw`(?:/home/|(?:/[^\s/]+)*/gcodes/|[A-Za-z]:\\Users\\)[^\r\n]*?\.(?:${EXTENSIONS})\b`, 'gi')
const FILE_NAME = /\S+\.(?:gcode|g|stl|3mf|cfg|step|stp|obj|ufp|bgcode|txt|log|json|zip)\b/gi
const PATH_SHAPE = /(?:[A-Za-z]:)?(?:[\\/][^\s"'`\\/]+){2,}/g

/** The message without anything a person typed or named: quoted text, file names and paths are placeholders. */
function scrubbed (message: string, quoted = true): string {
  return (quoted ? message.replace(/"[^"]*"|'[^']*'|`[^`]*`|\u201c[^\u201d]*\u201d|\u2018[^\u2019]*\u2019|\u00ab[^\u00bb]*\u00bb/g, '"..."') : message)
    .replace(SPACED_PATH, '<file>')
    .replace(FILE_NAME, '<file>')
    .replace(PATH_SHAPE, '<path>')
}

/** Apostrophes inside a word (Bob's, didn't) go first, so they cannot pair up into a quote that swallows the words between. */
function withoutApostrophes (message: string): string {
  return message.replace(/(?<=[A-Za-z])['’](?=[A-Za-z])/g, '')
}

function humanMessage (message: string): string {
  const clean = redact(scrubbed(withoutApostrophes(message)))
  for (const [pattern, text] of KNOWN) if (pattern.test(clean)) return text
  return clean.slice(0, 80).replace(/\d/g, 'N').trim() || 'Error'
}

/** Error classes of Control's own that do not end in Error or Exception. */
const KNOWN_ERROR_NAMES = new Set([
  'ApiProblem', 'AccessRefused', 'AccessUnavailable', 'ApiOffline', 'CollectionUnavailable', 'DevModeRefused',
  'DevModeRequestUnavailable', 'NewDevicesRefused', 'RemoteAuxRefused', 'RemoteOpenTimeout', 'RunTimeout',
  'StatusSilence', 'UploadRefusal'
])

/** The error's name, only when it is a standard class name (ends in Error or Exception) or one of Control's own; else `Error`. */
export function errorKind (name: string): string {
  return /^[A-Za-z]{1,40}$/.test(name) && (/(?:Error|Exception)$/.test(name) || KNOWN_ERROR_NAMES.has(name)) ? name : 'Error'
}

/** What replaces a word that is not in the vocabulary. */
const PLACEHOLDER = '*'

/**
 * The signature of an automatic crash event, the one thing sent without a person looking at it: the error's name and a
 * normalised message. A word is kept only if it is in the fixed vocabulary of Control's own error strings and common
 * engine errors (`SIGNATURE_WORDS`); numbers become `N`; any other word (a printer or user name, a file name) becomes
 * `*`, so nothing a person typed can get in.
 */
export function autoSignature (area: string, err: unknown): string {
  const { name, message, stack } = partsOf(err)
  const known = KNOWN.find(([pattern]) => pattern.test(message))
  const words = known
    ? known[1]
    : message.split(/\s+/).filter(Boolean).map((token) => {
      const core = token.replace(/['’]/g, '').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')
      if (/^\d+$/.test(core)) return 'N'
      return /^[A-Za-z]+$/.test(core) && SIGNATURE_WORDS.has(core.toLowerCase()) ? core.toLowerCase() : PLACEHOLDER
    }).filter((w, i, all) => w !== PLACEHOLDER || all[i - 1] !== PLACEHOLDER).join(' ').slice(0, 80)
  const kind = errorKind(name)
  const area_ = /^[A-Za-z0-9 ._-]{1,40}$/.test(area) ? area : 'App'
  return `${area_}: ${kind}${words ? `: ${words}` : ''} @ ${topFrameFile(stack)}`.slice(0, MAX_SIGNATURE_CHARS)
}

export function signatureOf (area: string, err: unknown): { signature: string, error: string } {
  const { name, message, stack } = partsOf(err)
  const head = `${name}: ${message}`
  const trace = frames(stack).slice(0, STACK_LINES).map(l => `    ${l}`)
  const error = redact([head, ...trace].join('\n')).slice(0, MAX_ERROR_CHARS)
  const signature = `${area}: ${humanMessage(message)} @ ${topFrameFile(stack)}`.slice(0, MAX_SIGNATURE_CHARS)
  return { signature, error }
}

/**
 * The signature and error of a Klipper recovery incident (`src/services/recovery`): `Recovery: <kind> @ <short
 * message>`. The message is Klipper's own state message, redacted, with its digits as `N` so one fault groups.
 */
export function recoveryReport (kind: string, message: string): { signature: string, error: string } {
  const clean = redact(message).replace(/\s+/g, ' ').trim()
  const short = scrubbed(clean, false).slice(0, 60).replace(/\d/g, 'N').trim() || 'no message'
  return {
    signature: `Recovery: ${kind} @ ${short}`.slice(0, MAX_SIGNATURE_CHARS),
    // G-code file and folder names in Klipper's message are replaced here, as in the signature: View shows this text.
    error: `Klipper recovery incident: ${kind}${clean ? `\n${scrubbed(clean, false)}` : ''}`.slice(0, MAX_ERROR_CHARS)
  }
}
