/** Ctrl+Shift+E on a set-up's page stops the printer being set up. No stop is drawn there: its holder says here that it is there. */
interface KeyStop {
  /** False while it is not on screen: a closed sheet. */
  active: boolean;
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

/** The one the key presses: the newest on screen. */
export const setupStopForKey = (): KeyStop | undefined => [...stops].reverse().find(s => s.active)

/** The key is the set-up's stop on the set-up's own pages only. Over a printer's page it is that printer's, as ever. */
export const isSetupPage = (path: string): boolean => path === '/setup' || path.startsWith('/printers/new/')
