/**
 * Ctrl+Shift+E on a set-up's page, or with the Bluetooth set-up window open, stops the printer being set up. No stop is
 * drawn there: its holder says here that it is there.
 */
interface KeyStop {
  /** False while it is not on screen: a closed sheet. */
  active: boolean;
  /** In a window that lies over a page: the key is its while it is open, whatever page that is. */
  overPage?: boolean;
  stop (): unknown;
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

/**
 * With no window open, the key is the set-up's stop on the set-up's own pages only. Over a printer's page it is that
 * printer's, as ever. By the route's name: an address can be typed in more than one way.
 */
export const isSetupPage = (route: string | null | undefined): boolean => route === 'setup' || route === 'new-printer'
