/**
 * How the Overview's Trackpad moves the head: "On release" (the default) is
 * one planned move, sent when the pointer lifts; "Live" is the head following
 * the pointer while it is down.
 *
 * Live needs the printer's own jog stream (Klipper MUON_JOG, Muon3D_Klipper
 * #125 and #132), so it is a runtime check on the connected printer, not a
 * constant: a printer without MUON_JOG keeps Live shown but off, and never
 * does it by sending a run of G1 moves. It is never offered mid-print (the
 * same rule as the rest of hand moving, KAN-2606): Klipper refuses MUON_JOG
 * then too.
 */
export type TrackpadMode = 'release' | 'live'

export const TRACKPAD_LIVE_REASON = 'Live moving arrives with a printer update'
export const TRACKPAD_LIVE_PRINTING_REASON = 'Not while printing'
export const TRACKPAD_MODE_KEY = 'm3d.trackpad.mode'

type Store = Pick<Storage, 'getItem' | 'setItem'>

const browserStore = (): Store | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** What was last chosen on this device (the person's own choice), 'release' when nothing or nothing usable. Whether Live can run now is `trackpadLiveGate`. */
export function readTrackpadMode (store: Store | null = browserStore()): TrackpadMode {
  try {
    return store?.getItem(TRACKPAD_MODE_KEY) === 'live' ? 'live' : 'release'
  } catch { return 'release' }
}

/** What the connected printer can do now, for `trackpadLiveGate`. */
export interface TrackpadLiveFacts {
  /** The printer's G-code commands (printer/getAvailableCommands): MUON_JOG is there when Klipper has [muon_jog]. */
  commands?: Record<string, unknown> | null
  /** The printer's Klipper config (printer.configfile.settings): a [muon_jog] section. */
  settings?: Record<string, unknown> | null
  /** The printer's muon_jog status object, when it reports one. */
  status?: unknown
  /** A real print is running or paused (print_stats), not the printer merely busy. */
  printing?: boolean
}

/** Klipper has the MUON_JOG streaming jog: any one of its commands, its config section or its status object says so. */
export function hasMuonJog (facts: Pick<TrackpadLiveFacts, 'commands' | 'settings' | 'status'>): boolean {
  const commands = facts.commands ?? {}
  return Object.keys(commands).some(k => k.toUpperCase() === 'MUON_JOG') ||
    !!facts.settings?.muon_jog ||
    (facts.status !== undefined && facts.status !== null && typeof facts.status === 'object')
}

/** Whether Live can be picked and run now, and the reason it can't. Never while printing; never without MUON_JOG. */
export function trackpadLiveGate (facts: TrackpadLiveFacts): { available: boolean, reason: string } {
  if (facts.printing) return { available: false, reason: TRACKPAD_LIVE_PRINTING_REASON }
  if (!hasMuonJog(facts)) return { available: false, reason: TRACKPAD_LIVE_REASON }
  return { available: true, reason: '' }
}

/** Remember the choice on this device. Live is remembered even on a printer that can't do it now; `trackpadLiveGate` decides whether it runs. */
export function writeTrackpadMode (mode: TrackpadMode, store: Store | null = browserStore()): TrackpadMode {
  const next: TrackpadMode = mode === 'live' ? 'live' : 'release'
  try { store?.setItem(TRACKPAD_MODE_KEY, next) } catch { /* private window: the choice lasts for this page only */ }
  return next
}
