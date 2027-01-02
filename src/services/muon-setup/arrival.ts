/**
 * A set-up page on a printer that is set up is no set-up: it may be printing. Unless this very visit ended the set-up, the
 * printer's own page takes the set-up page's place, and where this address cannot open that page, the set-up page says the
 * printer is set up and draws the stop.
 */
import { stopOrItsAnswer } from '@/services/control/leave-page'
import { isPrintersOwnPage, knownPrinters, printerPath } from '@/services/printer-pages'
import { slugForIdentity, slugSuffix } from '@/services/printer-pages/slug'
import { leaveSetup } from './page-from-setup'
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

/** How often a set-up page asks a printer again that it waits for. */
export const READ_AGAIN_MS = 4000

/**
 * For a page come back to: reads until the printer answers, as after a sleep the network can take longer than the page. The
 * second time at once: the client's own way back can end a read begun just before it. False once it is no longer `wanted`.
 */
export async function readUntilAnswered (read: () => Promise<unknown>, wanted: () => boolean): Promise<boolean> {
  for (let again = false; !await read(); again = true) {
    if (again && wanted()) await new Promise(resolve => setTimeout(resolve, READ_AGAIN_MS))
    if (!wanted()) return false
  }
  return wanted()
}

/**
 * Whether the printer being set up may move or heat: during the whole step of the calibrations (not every one of them
 * shows as a running item, loading filament does not), and while such an item runs.
 */
export function mayBeMoving (state: SetupState | null): boolean {
  if (!state) return false
  return state.op?.kind === 'ready_item' || (state.cursor === 'ready' && state.state !== 'complete')
}

/** A printer as its set-up page knows it: its name, and the four characters its page is found by, '' while not known. */
export interface SetupPrinter {
  name?: string | null;
  suffix: string;
}

/** The front page of the address this page came from. */
export const frontPage = (href: string = window.location.href) => new URL(import.meta.env.BASE_URL || '/', href)

/**
 * The normal page, with its stop, of the printer this page came from: the front page of its own address. The front page of
 * a name that every printer answers to is the list of them all, so there it is this printer's page in that list. Null there
 * while its four characters are not known.
 */
export function ownPage (printer: SetupPrinter, href: string = window.location.href): string | null {
  const front = frontPage(href)
  if (isPrintersOwnPage(front.origin, front)) return front.href
  const slug = slugForIdentity(printer)
  return slug && new URL(printerPath(slug).slice(1), front).href
}

/** Goes there at once: Back leads back to the set-up. */
export function openOwnPage (printer: SetupPrinter, location: Pick<Location, 'href' | 'assign'> = window.location) {
  const page = ownPage(printer, location.href)
  if (page) leaveSetup(page, () => location.assign(page))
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

/** A way to the printer's page that has not opened by then counts as none. */
export const OPENS_WITHIN_MS = 5000

/**
 * To the page of the printer this page came from, loaded afresh, in this page's place in the history. False, and nothing
 * moves, where this address has none for it, where the printer does not answer this browser there (nobody is signed in),
 * where the person has gone to another page meanwhile, where the page has said that it stays, or while a stop is under way
 * or its answer is on this page: both live in the page and would end with it. The set-up page then draws its own stop, and
 * "Open" is there for the person.
 */
export async function moveToNormalPage (
  printer: SetupPrinter,
  wanted: () => boolean,
  location: Pick<Location, 'href' | 'replace'> = window.location,
  ask: typeof fetch = (input, init) => window.fetch(input, init)
): Promise<boolean> {
  const from = location.href
  const page = ownPage(printer, from)
  if (!page) return false
  // Its own timer: not every browser has AbortSignal.timeout.
  const waited = new AbortController()
  const timer = setTimeout(() => waited.abort(), OPENS_WITHIN_MS)
  try {
    const answer = await ask(new URL('server/info', frontPage(from)).href, { cache: 'no-store', signal: waited.signal })
    if (!answer.ok) return false
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
  // Still on this page, and nothing to lose with it?
  if (location.href !== from || !wanted() || stopOrItsAnswer()) return false
  leaveSetup(page, () => location.replace(page))
  return true
}
