/**
 * A set-up page on a printer that is set up is no set-up: it may be printing. Unless this very visit ended the set-up, the
 * printer's own page takes the set-up page's place, and where this address cannot open that page, the set-up page says the
 * printer is set up and draws the stop.
 */
import { knownPrinters, printerPath } from '@/services/printer-pages'
import { slugSuffix } from '@/services/printer-pages/slug'
import { holdsSetup } from './screen'
import type { SetupLocal } from './state'
import { isSettledPhase, type SetupState } from './types'

/**
 * - `open`: not set up, or not known to be: the set-up's own screens.
 * - `finished-here`: this visit ended the set-up.
 * - `set-up-already`: set up, on arrival or by somebody else.
 */
export type SetupVisitIs = 'open' | 'finished-here' | 'set-up-already'

/** One visit of one set-up page, told every state it reads. A reload is a new visit. */
export class SetupVisit {
  /** The last unfinished state this visit saw had no other device at it. */
  private ours = false
  private sawComplete = false

  see (state: SetupState | null, local: SetupLocal): SetupVisitIs {
    if (!state || (typeof state.state === 'string' && !isSettledPhase(state.state))) return 'open'
    if (state.state !== 'complete') {
      const driver = state.driver
      this.ours = !driver || driver.kind === 'panel' || driver.lapsed || holdsSetup(state, local)
      return 'open'
    }
    // Set up, and its knob was never pressed: it takes nothing yet, and the press is the set-up's last step.
    if (state.needs_press) return 'open'
    // "Change Wi-Fi", chosen on this page after it had read that the printer is set up.
    const changing = local.changingWifi && this.sawComplete
    this.sawComplete = true
    if (changing) return 'open'
    return this.ours && local.droveSetup ? 'finished-here' : 'set-up-already'
  }

  /** This visit has read that the set-up is over. */
  get ended (): boolean {
    return this.sawComplete
  }

  /** The page was left and come back to. A set-up it had seen end is over: the next look is as a new visit's. */
  again (local: SetupLocal) {
    if (this.sawComplete && !local.changingWifi) this.ours = false
  }
}

/**
 * Whether the printer being set up may move or heat: during the whole step of the calibrations (not every one of them
 * shows as a running item, loading filament does not), and while such an item runs.
 */
export function mayBeMoving (state: SetupState | null): boolean {
  if (!state) return false
  return state.op?.kind === 'ready_item' || (state.cursor === 'ready' && state.state !== 'complete')
}

/** The front page of the printer this page came from, which is its normal page with its stop. */
const ownHome = (href: string) => new URL(import.meta.env.BASE_URL || '/', href)

/** Goes there at once: Back leads back to the set-up. */
export function openOwnPage (location: Pick<Location, 'href' | 'assign'> = window.location) {
  location.assign(ownHome(location.href).href)
}

/** The page the list opens for this printer, by its full id, its address, or else the one known printer with its four characters. */
export function normalPageFor (printer: { id: string, suffix: string, apiUrl: string }): string | null {
  const id = printer.id.toLowerCase()
  const address = printer.apiUrl.replace(/\/+$/, '').toLowerCase()
  const suffix = printer.suffix.trim().toLowerCase()
  const known = knownPrinters().filter(target => target.kind !== 'foreign')
  const found = known.filter(target => {
    const its = target.kind === 'cloud' ? target.printerId : target.kind === 'local' ? target.instance.endpointId ?? '' : ''
    if (id && its) return its.toLowerCase() === id
    // An address can have passed to another printer: not by it alone where the four characters differ.
    if (address && target.kind === 'local' && target.instance.apiUrl.replace(/\/+$/, '').toLowerCase() === address &&
      (!suffix || (slugSuffix(target.slug)?.toLowerCase() ?? suffix) === suffix)) return true
    return !id && slugSuffix(target.slug)?.toLowerCase() === suffix
  })
  const slugs = [...new Set(found.map(target => target.slug))]
  return slugs.length === 1 ? printerPath(slugs[0]) : null
}

/**
 * The page of the printer this page came from: its address's front page, loaded afresh, in this page's place in the
 * history. False, and nothing moves, where the printer does not answer this browser there (nobody is signed in), or where
 * the person has gone to another page meanwhile.
 */
export async function moveToNormalPage (
  location: Pick<Location, 'href' | 'replace'> = window.location,
  ask: typeof fetch = (input, init) => window.fetch(input, init)
): Promise<boolean> {
  const from = location.href
  const home = ownHome(from)
  try {
    const answer = await ask(new URL('server/info', home).href, { cache: 'no-store', signal: AbortSignal.timeout?.(5000) })
    if (!answer.ok) return false
  } catch {
    return false
  }
  // Still on this page?
  if (location.href !== from) return false
  location.replace(home.href)
  return true
}
