/**
 * Restarting the whole printer, or switching it off (KAN-13065, KAN-15200).
 * Control asks the person first and says what would be lost; after a restart it
 * waits for the printer to come back.
 *
 * A `muon_restart` component is planned; printers today do not have it, and
 * their `machine.reboot` and `machine.shutdown` do not look at a print. If it is
 * built, it refuses while an update is being written, and says so in one
 * sentence that Control shows. A print is Control's question.
 * HEAT is a check it must make itself before it ships: where Control can't read
 * the temperature, System.vue (`restartPrinter`, `shutDown`) leaves that to a
 * printer that lists the component.
 *
 * A printer that has it lists `muon_restart` among the components in
 * `server.info`, which every page reads over every route. One without it:
 *   - reached over plain HTTP at home: `machine.reboot`, as before;
 *   - reached through muon-link (Bluetooth, the relay, the encrypted local
 *     route): it takes `machine.reboot` and `machine.shutdown` from its owner's
 *     devices alone. A session it names as one keeps the buttons; for anybody
 *     else the row says where it can be done.
 *
 * Planned contract (Moonraker components/muon_restart.py, MuonOS system_routes.py,
 * muon-link docs/NETWORK_ROUTES.md):
 *   POST /machine/reboot     (plain HTTP)  200, or { reason, message } beside `error`
 *   POST /muon-link/restart  (muon-link)   202, or { detail: { code, message } }
 *   POST /machine/shutdown   (every way; through muon-link the owner's devices only)
 * No body on any. The answer comes before the restart.
 */
import { PRODUCT_FULL } from '@/services/suite/product-name'
export const RESTART_COMPONENT = 'muon_restart'
export const RESTART_PATH = '/machine/reboot'
export const LINK_RESTART_PATH = '/muon-link/restart'
export const SHUTDOWN_PATH = '/machine/shutdown'

/** A printer that is asked may look at itself before it answers; this allows about a minute. */
export const ASK_TIMEOUT_MS = 70_000

export const restartPath = (viaLink: boolean): string => (viaLink ? LINK_RESTART_PATH : RESTART_PATH)

/** How the printer can be restarted or switched off from this page: asked, told as before, or not from here. */
export type HostWay = 'ask' | 'tell' | 'not-here'

/**
 * The one rule for both rows. `owner`: the printer itself has named this session as its owner's (`namedOwner`), and
 * hasn't refused it a restart or a shut down since.
 */
export function hostWay (supported: boolean, viaLink: boolean, owner: boolean): HostWay {
  if (supported) return 'ask'
  return !viaLink || owner ? 'tell' : 'not-here'
}

export type RestartAnswer =
  | { kind: 'restarting' }
  | { kind: 'refused', reason: string, message: string }
  /** No answer: it may have happened, or the request never arrived. Never shown as done. */
  | { kind: 'silent' }

export const NOT_NOW = "The printer can't restart right now. Try again in a few minutes."

/** For a refusal that comes without a sentence of its own. */
const SENTENCES: Record<string, string> = {
  password_required: 'Enter the printer\'s connection password first.',
  viewer_read_only: 'You can only watch this printer.',
  owner_only: "Only the printer's owner can do this.",
  forbidden: "Only the printer's owner can do this from here."
}
/** Answers whose own words are about the connection, not about what was asked. */
const OWN_WORDS_DO_NOT_HELP = new Set(['viewer_read_only', 'password_required', 'forbidden'])

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** What the printer's answer means. Its own sentence wins, whichever of the two shapes it comes in. */
export function restartOutcome (status: number, data: unknown): RestartAnswer {
  if (status >= 200 && status < 300) return { kind: 'restarting' }
  const body = isObject(data) ? data : {}
  const detail = isObject(body.detail) ? body.detail : {}
  const reason = text(body.reason) || text(detail.code) || text(body.error) || 'unknown'
  const own = OWN_WORDS_DO_NOT_HELP.has(reason) ? '' : text(body.message) || text(detail.message)
  return { kind: 'refused', reason, message: own || SENTENCES[reason] || NOT_NOW }
}

/** muon-link answers this read to an owner's device and refuses it to every other role, in every version. */
export const OWNERS_READ = '/muon-link/pairing'

/**
 * Whether the printer itself takes this session for its owner's. Only its own
 * answer counts: the accounts service calls a linked owner an operator, and
 * what a page remembers may be old. No answer is a no.
 */
export async function namedOwner (http: Pick<Http, 'get'>): Promise<boolean> {
  try {
    const r = await http.get(OWNERS_READ, { validateStatus: () => true, timeout: 10_000 })
    return r.status === 200
  } catch {
    return false
  }
}

interface Http {
  get: (url: string, config?: Record<string, unknown>) => Promise<{ status: number, data: unknown }>
  post: (url: string, data?: unknown, config?: Record<string, unknown>) => Promise<{ status: number, data: unknown }>
}

/** One request, never repeated by itself: it happens when a person asks, once. */
async function ask (path: string, http: Pick<Http, 'post'>): Promise<RestartAnswer> {
  try {
    const r = await http.post(path, undefined, { validateStatus: () => true, timeout: ASK_TIMEOUT_MS })
    return restartOutcome(r.status, r.data)
  } catch {
    return { kind: 'silent' }
  }
}

export const askForRestart = (viaLink: boolean, http: Pick<Http, 'post'>): Promise<RestartAnswer> => ask(restartPath(viaLink), http)
export const askForShutdown = (http: Pick<Http, 'post'>): Promise<RestartAnswer> => ask(SHUTDOWN_PATH, http)

const PROC_STATS = '/machine/proc_stats'

/**
 * Whether the printer has started since `askedAt`: a connection that dropped
 * and came back looks the same as a restart. Its own uptime tells, so the two
 * clocks are never compared. Null when it can't be read.
 */
export async function startedSince (askedAt: number, http: Pick<Http, 'get'>, clock: () => number = Date.now): Promise<boolean | null> {
  try {
    const r = await http.get(PROC_STATS, { validateStatus: () => true, timeout: 5000 })
    const body = isObject(r.data) ? r.data : {}
    const uptime = (isObject(body.result) ? body.result : body).system_uptime
    if (r.status !== 200 || typeof uptime !== 'number' || !(uptime > 0)) return null
    return uptime * 1000 < clock() - askedAt
  } catch {
    return null
  }
}
/** A printer that has just come back may need this long before it answers that. */
export const PROOF_WITHIN_MS = 30_000

/** The hot end was cool enough for Control and not yet for the printer, which knows its heat sink: ask again after this. */
export const COOLING_AGAIN_MS = 20_000

/** A print that was told to stop and still goes on after this: the shut down that waits for it ends, and says so. */
export const PRINT_STOPS_WITHIN_MS = 30_000

/** Longer than this between two looks of the cooling wait, and the page was asleep. */
export const ASLEEP_AFTER_MS = 5000

/** "Leave" was chosen and the page is still here after this: the wait ends, unsent. */
export const LEAVE_STUCK_MS = 30_000

/**
 * The words, from the question to the end. The person may be far away: they
 * say what happens, how long it takes, and what to do if it doesn't come back.
 */
export const RESTART_WORDS = {
  confirm: "Everything on it restarts. It is away for 1 to 2 minutes and comes back by itself; this page waits for it. If it isn't back after 5 minutes, somebody has to switch it off and on at the printer.",
  note: 'When a print would stop, Restart, Shut down and the Klipper restarts ask first and say so.',
  asking: 'Asking the printer…',
  running: 'Restarting',
  runningLine: 'Usually 1 to 2 minutes. This page waits for it.',
  back: 'Back',
  refused: 'Not restarted',
  noAnswer: 'No answer',
  noAnswerLine: 'Look at the printer before you try again: it may have done it all the same.',
  connectedAgain: 'Connected again',
  connectedAgainLine: "This page can't tell whether it restarted. Look at the printer.",
  unseen: `${PRODUCT_FULL} can't see how hot it is. It may still be hot. If it is, its cooling fan can stop.`,
  unseenNow: `${PRODUCT_FULL} can no longer see what the printer is doing or how hot it is, so nothing was sent. Press it again.`,
  startedSomething: 'The printer started something, so nothing was sent. Press it again.',
  questionStands: 'Answer the question first.',
  pageSlept: 'The page was asleep, so nothing was sent. Press it again.',
  pageHidden: 'The page was in the background, so nothing was sent. Press it again.',
  pageClosed: 'The page closed, so nothing was sent.',
  stopped: (name: string) => `You pressed stop, so ${name} was not shut down.`,
  stoppedNotSent: 'You pressed stop, so nothing was sent.',
  hasStopped: (name: string) => `${name} has stopped, so nothing was sent. Press it again if you still want to.`,
  hasStoppedNotOff: (name: string) => `${name} has stopped, so it wasn't switched off. Press Shut down again if you still want to.`,
  hasStoppedNotRestarted: (name: string) => `${name} has stopped, so it wasn't restarted. Press Restart again if you still want to.`,
  klipperReloads: 'Klipper reloads its settings.',
  busyKlipper: 'The printer is busy or heating. A Klipper restart stops what it is doing and turns the heaters off.',
  otherPrint: 'Another print is on the printer now, so nothing was sent.',
  cancelledNotOff: (name: string) => `The print was told to stop. ${name} wasn't shut down.`,
  cancelUnseen: (name: string) => `${PRODUCT_FULL} can't tell whether the print has stopped. ${name} wasn't shut down. Look at the printer.`,
  heatersToldNotOff: (name: string) => `The heaters were told to turn off. ${name} wasn't shut down. Look at the printer.`,
  notStopping: "The print hasn't stopped. Look at the printer.",
  keepOpen: (name: string) => `Keep this page open until ${name} has shut down.`,
  leaveCancels: (name: string, heat: string) => `Leaving cancels the shut-down of ${name}. ${heat} Leave anyway?`,
  leaveAsked: (name: string) => `${name} was already asked to shut down. Leave anyway?`,
  heatersOff: 'Its heaters are off.',
  heaterSet: (heater: string, target: number) => `${heater} is still set to ${target} °C.`,
  heatersUnseen: `${PRODUCT_FULL} can't see whether its heaters are off.`,
  backgrounded: (name: string) => `The page was in the background, so ${name} was not shut down.`,
  choseLeave: (name: string) => `You chose to leave, so ${name} was not shut down.`,
  alreadySent: (name: string) => `${name} was already sent the shut-down.`,
  askedAlready: (name: string) => `${name} was already asked to shut down. Look at the printer to see whether it did.`,
  slept: (name: string) => `The page was asleep, so ${name} was not shut down.`,
  leftPage: (name: string) => `You left the page, so ${name} was not shut down.`,
  keepItOn: 'Keep it on',
  calledOff: (name: string) => `You called it off, so ${name} stays on.`,
  restartInstead: (name: string) => `You chose Restart, so ${name} wasn't shut down.`,
  coolingAskLine: 'It waits for your answer.',
  coolingBusyLine: 'Waiting for the printer to finish what it is doing.',
  updating: 'Not while an update is installing. It can be restarted when the update has finished.',
  onTrialOff: (name: string) => `This update isn't confirmed yet. If you shut down now, ${name} may go back to the old version.`,
  heatedAgain: (name: string) => `A heater was set again, so ${name} wasn't shut down. Press Shut down again if you still want to.`,
  updateStarted: (name: string) => `An update has started, so ${name} wasn't shut down. Press Shut down again if you still want to.`,
  onTrial: (name: string) => `This update isn't confirmed yet. If you restart now, ${name} may go back to the old version.`,
  unreadable: (name: string) => `${PRODUCT_FULL} can't read ${name}'s temperature, so nothing was sent. Look at the printer, then try again.`,
  coolingUnreadable: (name: string) => `${PRODUCT_FULL} can't read ${name}'s temperature, so it waits. Nothing is sent until it can.`,
  coolingHeaterLine: 'Waiting for the heaters to be off.',
  goingOff: 'Switching off',
  goingOffLine: 'It stays off until somebody switches it off and on at the printer.',
  notOff: 'Not switched off',
  notOffLine: 'It is still on and works as before. Try again, or switch it off at the printer.',
  wayChanged: (name: string) => `The connection to ${name} changed while it cooled, so nothing was sent. Try again.`,
  unreachable: (name: string) => `${PRODUCT_FULL} can't reach ${name}, so nothing was sent. Try again when it answers.`,
  notSent: (asked: string, now: string) => asked === now
    ? `The connection to ${asked} changed, so nothing was sent. Try again.`
    : `You switched to ${now}, so nothing was sent to ${asked}.`,
  sentOff: 'Shut down sent',
  sentOffLine: (name: string) => `${PRODUCT_FULL} can't confirm that ${name} is off. Look at the printer.`,
  notStarted: "The printer didn't restart",
  notStartedLine: 'It is still on and works as before. Try again, or switch it off and on at the printer.',
  notBack: 'Not back yet',
  notBackLine: 'It has been away for 5 minutes. Somebody has to switch it off and on at the printer. This page keeps looking for it.'
}
/** Still connected this long after its yes: it did not restart. The printer itself gives up after 45 s. */
export const NOT_STARTED_AFTER_S = 90
/** Away this long: time to say what to do. */
export const NOT_BACK_AFTER_S = 300
