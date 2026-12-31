import type { StopFailure, stopState } from '@/services/control/emergency-stop'

/**
 * The notice's words that are the same in the phone app (KAN-13215, KAN-13216): for a stop that landed, and for one that
 * may not have. StopNotice has its own for everything else.
 */
interface Said {
  phase: string
  printerName: string
  why: string | null
  /** The press is still under way. */
  trying: boolean
  /** No open connection to the printer when it was pressed. */
  offline: boolean
  otherPrinter: string | null
  /** Another printer that is known here and was the last to answer at the address. */
  there?: string
  /** Nothing of the press has left this device so far. */
  nothingSent?: boolean
  /** Not this one, but a printer whose id was only learned during the press has stopped: its name, '' for none that tells them apart. */
  learnedStopped?: string | null
  /** Another printer, which nobody here knows, answered at the address as well. */
  stranger?: boolean
  /** The one that took it has a new id and this one's own real name: most likely this one, set up afresh. */
  setUpAfresh?: boolean
  /** This page can sign in to the printer the stop was for, at an address that has proved to be it. */
  signIn?: boolean
  /** Another printer saved here has answered at its own address, which is still being asked. */
  savedThere?: boolean
  /** The one that took it there has an id saved nowhere here. */
  newIdentity?: boolean
  /** That id is one the page shows, known here after all. */
  newKnown?: boolean
  /** The real name it gave, '' for none or a default one: with none, nothing says it is another printer. */
  newName?: string
  /** As it was pressed, nothing from this page could reach the printer (KAN-14730). */
  noWay?: boolean
}

/**
 * Another printer saved here answers at its address, nothing has confirmed this one, and nobody else has answered there
 * since: said at once, and still once the press is over.
 */
export function savedThereNow ({ phase, savedThere, why }: Pick<Said, 'phase' | 'savedThere' | 'why'>): boolean {
  return phase === 'failed' && !!savedThere && why !== 'elsewhere'
}

export const OR_ELSE = 'Use the stop on the printer\'s screen if it shows one, or switch it off at the power.'

/**
 * Beside the stop, before a press, where nothing from this page can reach the printer (KAN-14730). `maybe`: this network's
 * list is still on its way and may yet bring a way, so it is not said as a fact (KAN-15010).
 */
export function noWayLine (name: string, maybe = false): string {
  return `This browser ${maybe ? 'may not' : "can't"} reach ${name}. To stop it, use the stop on its own screen if it shows one, or switch it off at the power.`
}

/** From 2 s, while the press lasts: one wording in Control and both apps. Where nothing has left the device, it says so. */
export function notConfirmedYet (name: string, nothingSent = false): string {
  const so = nothingSent ? 'nothing sent yet' : 'not confirmed yet'
  return `${name && name !== 'the printer' ? `${name}: ${so}` : so[0].toUpperCase() + so.slice(1)}. Still trying.`
}

/** The last words where a press can no longer be followed. */
export function notConfirmedLast (name: string): string {
  return name && name !== 'the printer' ? `${name}: not confirmed. Check the printer.` : 'Not confirmed. Check the printer.'
}

/** The open connection had named another printer: `there`, where it is known by a name. */
export function otherAtAddress (name: string, there = ''): string {
  return there ? `A different printer, ${there}, is at ${name}'s address. Its own stop is under All printers.` : `A different printer is at ${name}'s address.`
}

/** Beside a "Stopped" that stands: another printer, which nobody here knows, answered at the address as well. */
export const STRANGER_THERE = 'Another printer answered at its address too.'

const capital = (text: string) => text && text[0].toUpperCase() + text.slice(1)

// Only this printer's own confirmation may say Stopped. Keep the table
// exhaustive, including the phases whose full words come from StopNotice.
const verdicts = {
  sending: 'Sending',
  stopped: 'Stopped',
  none: 'Not sent',
  unreachable: 'NOT reached',
  unreached: 'NOT reached',
  taken: 'NOT stopped',
  unconfirmed: 'Not confirmed',
  refused: 'NOT stopped',
  elsewhere: 'NOT stopped',
  unproven: 'Not confirmed',
  denied: 'NOT stopped',
  unsettled: 'Not confirmed',
  withheld: 'Not sent',
  unsent: 'Not sent'
} satisfies Record<StopFailure | Exclude<typeof stopState.phase, 'idle' | 'failed'>, string>

export function stripVerdict (state: typeof stopState): string {
  const { phase, why, noWay, nothingSent } = state
  if (phase === 'idle') return ''
  if (noWay && (phase === 'sending' || (phase === 'failed' && why !== 'elsewhere'))) return 'NOT reached'
  if (phase !== 'failed') return verdicts[phase]
  // Same precedence as agreedWords, even when another printer stopped.
  if (why === 'unproven' && (state.stranger || typeof state.learnedStopped === 'string')) return 'Not confirmed'
  if (why === 'elsewhere' && (state.setUpAfresh || state.newIdentity || state.newKnown)) return 'Not confirmed'
  if (savedThereNow(state) && why !== 'taken') return nothingSent ? 'NOT stopped' : 'Not confirmed'
  if (why === 'unconfirmed' && state.trying && nothingSent) return 'Not sent'
  return why ? verdicts[why] : 'NOT reached'
}

export function agreedWords ({ phase, printerName: name, why, trying, offline, otherPrinter, there, nothingSent, learnedStopped, stranger, setUpAfresh, signIn, savedThere, newIdentity, newKnown, newName, noWay }: Said): { title: string, detail: string } | null {
  const Name = capital(name)
  // Said from the start and never softened: only its own "Stopped" changes it. That another printer took it is more exact.
  if (noWay && (phase === 'sending' || (phase === 'failed' && why !== 'elsewhere'))) return { title: `The stop did NOT reach ${name}.`, detail: OR_ELSE }
  if (phase === 'stopped') {
    const too = otherPrinter ? ` ${capital(otherPrinter)}, now at its old address, took the stop too.` : ''
    return { title: `${Name} stopped.`, detail: `It has to restart before it can do anything else.${too}` }
  }
  if (phase !== 'failed') return null
  const which = capital(name && name !== 'the printer' ? name : 'This printer')
  if (why === 'unproven' && (stranger || typeof learnedStopped === 'string')) {
    // Of another one it is only said that it stopped where it has said so itself, and by a name that tells the two apart.
    return { title: `${learnedStopped ? `${capital(learnedStopped)} stopped. ` : ''}${which}: not confirmed.`, detail: OR_ELSE }
  }
  if (why === 'elsewhere' && setUpAfresh) {
    return { title: `${which}: not confirmed.`, detail: `${OR_ELSE} It may have been set up afresh: add it again afterwards.` }
  }
  // An id saved nowhere here took it there under another name: by its words, a different printer (the name decides only them).
  if (why === 'elsewhere' && newIdentity && !newKnown) return { title: `${which}: not confirmed.`, detail: newName ? `${otherAtAddress(name)} ${OR_ELSE}` : OR_ELSE }
  const saysThere = savedThereNow({ phase, savedThere, why })
  // While nothing has gone out that is still said first; what is at the address, and what to do, beside it.
  if (saysThere && why !== 'taken') {
    return { title: nothingSent ? `NOT stopped: nothing was sent to ${name}` : `${which}: not confirmed.`, detail: `${otherAtAddress(name)} ${OR_ELSE}` }
  }
  if (why === 'unconfirmed' && trying) return { title: notConfirmedYet(name, nothingSent), detail: OR_ELSE }
  if (why === 'unconfirmed') return { title: `${Name}'s stop is not confirmed. ${OR_ELSE}`, detail: '' }
  if (why === 'refused') {
    const then = signIn ? ' If you have a sign-in for this printer, sign in and press stop again.' : ''
    return { title: `NOT stopped: ${name} did not take the stop`, detail: `${OR_ELSE}${then}` }
  }
  if (why === 'withheld') return { title: `Couldn't send the stop to ${name}.`, detail: OR_ELSE }
  if (why === 'unreached') return { title: `The stop did NOT reach ${name}. ${OR_ELSE}`, detail: '' }
  if (why === 'taken') {
    const last = `${there || 'Another printer'} was the last to answer at ${name}'s address, and has its own stop under All printers. To stop ${name}, use the stop on its own screen if it shows one, or switch it off at the power.`
    return { title: `NOT stopped: nothing was sent to ${name}`, detail: saysThere ? `${otherAtAddress(name)} ${last}` : last }
  }
  if (why !== 'unreachable') return null
  return { title: offline ? `Not connected to ${name}. ${OR_ELSE}` : `The stop did NOT reach ${name}. ${OR_ELSE}`, detail: '' }
}
