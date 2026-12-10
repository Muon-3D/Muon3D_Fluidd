/**
 * The last console lines of this page, kept so a report can show exactly what it would send (E07 SPEC 5.1.1).
 * 50 lines of at most 500 characters, a fixed ring with O(1) push. Installed once, only when the reports flag is on
 * (`install.ts`); with the flag off nothing here ever runs. Nothing leaves the browser from here: `tail()` is read by
 * the report sheet and by a manual report, redacted.
 */
import { redact } from './redact'

export const RING_LINES = 50
export const LINE_CHARS = 500

const LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const
type Level = typeof LEVELS[number]

const ring: Array<string | undefined> = new Array(RING_LINES)
let next = 0
let count = 0
let installed = false

function pad (n: number, width = 2): string {
  return String(n).padStart(width, '0')
}

export function stamp (at: Date = new Date()): string {
  return `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}.${pad(at.getMilliseconds(), 3)}`
}

function cut (text: string): string {
  return text.length > LINE_CHARS ? text.slice(0, LINE_CHARS) : text
}

/** One console argument as text: never a DOM node, objects as JSON cut to 500 characters. */
export function textOf (value: unknown): string {
  if (typeof value === 'string') return cut(value)
  if (value instanceof Error) return cut(`${value.name}: ${value.message}`)
  if (typeof Node !== 'undefined' && value instanceof Node) return '[DOM node]'
  if (typeof value === 'object' && value !== null) {
    try {
      return cut(JSON.stringify(value) ?? String(value))
    } catch {
      return '[unprintable object]'
    }
  }
  return cut(String(value))
}

/** Pushes one line, `HH:MM:SS.mmm <level> <text>`, cut to 500 characters. */
export function pushLine (level: string, text: string, at?: Date) {
  ring[next] = cut(`${stamp(at)} ${level} ${text}`)
  next = (next + 1) % RING_LINES
  if (count < RING_LINES) count++
}

/** The lines, oldest first, redacted: exactly what a report would send. */
export function tail (): string[] {
  const out: string[] = []
  const first = count < RING_LINES ? 0 : next
  for (let i = 0; i < count; i++) {
    const line = ring[(first + i) % RING_LINES]
    if (line !== undefined) out.push(cut(redact(line)))
  }
  return out
}

export function clearRing () {
  ring.fill(undefined)
  next = 0
  count = 0
}

/** Wraps console.log/info/warn/error/debug (keeping the originals) and listens for the page's own errors. */
export function installConsoleRing () {
  if (installed) return
  installed = true
  for (const level of LEVELS) {
    const original = console[level] as (...args: unknown[]) => void
    console[level] = function (this: unknown, ...args: unknown[]) {
      try {
        pushLine(level as Level, args.map(textOf).join(' '))
      } catch { /* the ring never breaks a console call */ }
      return original.apply(this, args)
    }
  }
  if (typeof window === 'undefined') return
  window.addEventListener('error', (event: ErrorEvent) => {
    pushLine('error', textOf(event.error ?? event.message))
  })
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    pushLine('error', `Unhandled rejection: ${textOf(event.reason)}`)
  })
}
