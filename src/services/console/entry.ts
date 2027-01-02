import type { ConsoleEntry } from '@/store/console/types'

export type EntryKind = 'command' | 'error' | 'warning' | 'info'

/** A console line's text: the store keeps sanitised HTML, with <br /> for line breaks. */
export function entryText (message: string): string {
  return message
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

/** Klipper starts an error with !!; a warning says so. */
export function entryKind (entry: Pick<ConsoleEntry, 'message' | 'type'>): EntryKind {
  if (entry.type === 'command') return 'command'
  const text = entryText(entry.message)
  if (text.startsWith('!!')) return 'error'
  if (/\bwarn(ing)?\b/i.test(text)) return 'warning'
  return 'info'
}
