export const CURRENT_MS = 30000

export function currentReading (at: number | undefined, now = Date.now()): boolean {
  return typeof at === 'number' && at > 0 && at <= now && now - at < CURRENT_MS
}

const states = { printing: 'Printing', paused: 'Paused', ready: 'Idle', error: 'Error' }
export type ReadingState = keyof typeof states

export function readingState (state?: string): ReadingState | undefined {
  if (state === 'printing' || state === 'paused') return state
  if (state === 'error' || state?.startsWith('klipper ')) return 'error'
  if (['ready', 'idle', 'standby', 'complete', 'cancelled'].includes(state ?? '')) return 'ready'
}

function ageOf (at: number | undefined, now: number, locale: string): string {
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || at <= 0 || at > now || !Number.isSafeInteger(now)) return 'time unknown'
  const seconds = Math.floor((now - at) / 1000)
  const unit = seconds < 60 ? 'second' : seconds < 3600 ? 'minute' : seconds < 86400 ? 'hour' : 'day'
  const count = Math.floor(seconds / { second: 1, minute: 60, hour: 3600, day: 86400 }[unit])
  try {
    return new Intl.RelativeTimeFormat(locale.replace('_', '-'), { style: 'short' }).format(-count, unit)
  } catch {
    return `${count} ${{ second: 'sec', minute: 'min', hour: 'h', day: 'd' }[unit]} ago`
  }
}

/** Control supplies its translations. Accounts and the startup view can use this before Vue loads. */
export function lastReading (kind: ReadingState, progress: number | null | undefined, at: number | undefined, now: number, words?: {
  locale: string
  t: (key: string, params?: Record<string, string>) => unknown
}): string {
  const age = ageOf(at, now, words?.locale ?? 'en')
  if (kind === 'ready' && age === 'time unknown') return 'State unknown, time unknown'
  const percent = (kind === 'printing' || kind === 'paused') && typeof progress === 'number' && progress >= 0 && progress <= 1
    ? ` ${Math.floor(progress * 100)}%`
    : ''
  const state = String(words?.t(`app.last_state.${kind}`) ?? states[kind]) + percent
  return String(words?.t('app.last_state.reading', { state, age }) ?? `${state}, ${age}`)
}
