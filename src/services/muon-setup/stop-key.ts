/** Ctrl+Shift+E during a set-up is the stop on the page: the page's stop says here that it is there. */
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
