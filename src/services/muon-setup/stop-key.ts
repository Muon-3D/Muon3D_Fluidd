/**
 * Whose Ctrl+Shift+E is. On a printer's own page always that printer's, whatever window is open over it. On any other page,
 * All printers and the set-up's own among them, it is the printer's in an open Bluetooth set-up window; and on a set-up's own
 * page the one's that is being set up. No stop is drawn in a set-up: its holder says here that it is there.
 */
import type { StopTarget, StopWay } from '@/services/control/emergency-stop'

interface KeyStop {
  /** False while it is not on screen: a closed sheet. */
  active: boolean;
  /** In a window that lies over a page: the key is its while it is open, but over no printer's own page. */
  overPage?: boolean;
  stop (): unknown;
  /** Its open connections to the printer with this full id. Null where it is about another one. */
  waysTo? (id: string): (() => StopWay[]) | null;
}

const stops: KeyStop[] = []

export function holdStopKey (stop: KeyStop): () => void {
  stops.push(stop)
  return () => {
    const at = stops.indexOf(stop)
    if (at >= 0) stops.splice(at, 1)
  }
}

/** The one the key presses: an open window's, else the newest on screen. */
export function setupStopForKey (): KeyStop | undefined {
  const shown = [...stops].reverse().filter(s => s.active)
  return shown.find(s => s.overPage) ?? shown[0]
}

/** A printer's own page: its address names the printer. */
export const isPrinterPage = (route: { params?: Record<string, string> } | null | undefined): boolean => !!route?.params?.printer

/**
 * The stop of a printer's own page, where the window over it is about that very printer: the window's connection is one more
 * way there, and may be the only one. Null where it is not, and the page's stop is as ever.
 */
export function withWindowsWays (page: StopTarget | null, held: KeyStop | undefined): StopTarget | null {
  const extra = page?.id && held?.overPage ? held.waysTo?.(page.id) : null
  return page && extra ? { ...page, extra } : null
}

/**
 * With no window open, the key is the set-up's stop on the set-up's own pages only. Over a printer's page it is that
 * printer's, as ever. By the route's name: an address can be typed in more than one way.
 */
export const isSetupPage = (route: string | null | undefined): boolean => route === 'setup' || route === 'new-printer'
