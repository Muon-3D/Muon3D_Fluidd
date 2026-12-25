/**
 * When Klipper on a printer was last seen to come back (KAN-13412): a stop that was never answered before that is over. Only
 * what Control hears or reads anyway is noted here, nothing is asked for it. It imports nothing.
 */
const restarted = new Map<string, number>()
/** The printers whose Klipper was last seen not to run, and since when at the latest that was so. */
const down = new Map<string, number>()

/** From damaged saved data an id may be a number: that must not cost a stop. */
const text = (id: unknown) => String(id).toLowerCase()

/** Klipper on this printer has come back, at `at` at the earliest. */
export function noteRestarted (id: string | null | undefined, at = Date.now()) {
  if (!id) return
  restarted.set(text(id), Math.max(at, restarted.get(text(id)) ?? 0))
}

/**
 * The states Klipper leaves only by a restart. Not "startup": Moonraker says that too while it has only just connected to
 * Klipper again, which may be in the middle of a print.
 */
const DOWN = ['klipper shutdown', 'klipper error']

/**
 * A card's reading, as `statusFrom` words it, asked for at `asked`. Ready alone says nothing: only a printer that was down, and
 * is ready now, has come back, some time after it was last seen down. While Moonraker has lost its link to Klipper there is no
 * reading at all.
 */
export function noteReading (id: string | null | undefined, state: string | null | undefined, asked: number) {
  if (!id || !state) return
  const key = text(id)
  if (state.startsWith('klipper ')) {
    if (DOWN.includes(state)) down.set(key, asked)
    return
  }
  const since = down.get(key)
  down.delete(key)
  if (since !== undefined) noteRestarted(key, since)
}

export const restartedSince = (id: string, time: number) => (restarted.get(text(id)) ?? 0) > time

export function forgetRestarts () {
  restarted.clear()
  down.clear()
}
