/**
 * Why a printer cannot be opened securely right now, in plain words (KAN-13413). Only what this page knows: what the
 * service lists for the printer, what its secure ways did in this open, and what the browser can do. A browser tells a
 * page very little about a connection that failed, so where the reason is not known the words say that.
 */
import { discoveryState } from './discovery'
import { cloudState } from './state'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { triesOf } from './secure-tries'

export type WhyNotSecure =
  /** Some secure way has not answered yet. */
  | 'pending'
  /** Saved by its address alone. */
  | 'no-id'
  /** The Muon3D service cannot be reached. */
  | 'no-service'
  /** The service was asked, and does not see the printer on this network. */
  | 'not-here'
  | 'no-certificate'
  /** The service lists no way without the name for it, and its name does not answer here. */
  | 'old-software'
  /** Its name and the way without the name were both tried, and neither answered. */
  | 'neither'
  | 'old-browser'
  | 'page-part'
  | 'slow'
  | 'error'
  | 'unknown'

/** The one reason, from what is known now. */
export function whyNotSecure (id: string | null | undefined): WhyNotSecure {
  if (!id) return 'no-id'
  const want = id.toLowerCase()
  const row = discoveryState.cloud.find(p => p.printerId.toLowerCase() === want)
  if (!row) {
    if (!discoveryState.cloudChecked) return 'pending'
    if (discoveryState.cloudFailed) return 'no-service'
    // Emptied and not read again yet: the network has just changed.
    return discoveryState.cloudAt ? 'not-here' : 'pending'
  }
  const { name, lan } = triesOf(want)
  if (name === 'asking' || lan === 'asking') return 'pending'
  if (row.wt) {
    if (typeof window === 'undefined' || !('WebTransport' in window)) return 'old-browser'
    if (lan === 'missing') return 'page-part'
    if (!lan) return 'pending'
    return name === 'unreachable' || name === 'late' ? 'neither' : 'unknown'
  }
  if (!secureNameOf({ secure_name: row.secureName })) return 'no-certificate'
  switch (name) {
    case 'unreachable': return 'old-software'
    case 'late': return 'slow'
    case 'answered': return 'error'
    case undefined: return 'pending'
    default: return 'unknown'
  }
}

export interface WhyWords {
  /** What follows "because", with no full stop. */
  because: string;
  /** What would put it right. */
  fix: string;
}

/** `name` in both is the printer's: the sentence before "because" has just named it. */
export function whyWords (id: string | null | undefined, name: string): WhyWords {
  const mine = !!id && cloudState.printers.some(p => p.id.toLowerCase() === id.toLowerCase())
  const orLink = mine ? '' : ', or link the printer to your account'
  switch (whyNotSecure(id)) {
    case 'pending': return {
      because: "its secure connection hasn't answered yet",
      fix: `Wait a moment. If it answers, ${name} opens by itself.`
    }
    case 'no-id': return {
      because: 'this browser only knows its address, not which printer it is',
      fix: `Update the printer${orLink}.`
    }
    case 'no-service': return {
      because: `we can't reach Muon3D over the internet to confirm that this is really ${name}`,
      fix: "Check this device's internet connection, then try again."
    }
    case 'not-here': return {
      because: `Muon3D doesn't see ${name} on the same network as this device, so it can't confirm that this is really ${name}`,
      fix: `Join the printer's network, with any VPN turned off, then try again${orLink}.`
    }
    // Why it holds none is not known here: it may never have had one, or it could not be renewed.
    case 'no-certificate': return {
      because: 'it has no certificate for a secure connection',
      fix: 'Connect the printer to the internet, then try again.'
    }
    case 'old-software': return {
      because: "its software doesn't offer a secure connection on this network yet",
      fix: 'Update the printer, then try again.'
    }
    // Not that the network hides the name: a browser does not say why a name failed.
    case 'neither': return {
      because: 'neither its secure address nor the other secure way answered',
      fix: `Try another network${orLink}.`
    }
    case 'old-browser': return {
      because: "this browser can't connect securely on this network",
      fix: `Update this browser${orLink}.`
    }
    case 'page-part': return {
      because: "a part of this page that makes the secure connection isn't working",
      fix: `Reload this page, or try another browser${orLink}.`
    }
    case 'error': return {
      because: 'its secure address answers with an error',
      fix: 'The printer may still be starting. Wait a minute, then try again.'
    }
    case 'slow':
    case 'unknown': return {
      because: "the secure connection didn't answer",
      fix: `Wait a moment, then try again${orLink}.`
    }
  }
}

/** The sentence. "Can be opened" only once the printer has answered at its address. */
export function insecureLine (id: string | null | undefined, name: string, reached = true): string {
  const { because } = whyWords(id, name)
  return reached
    ? `${name} can be opened, but the connection won't be secure, because ${because}.`
    : `There is no secure connection to ${name} right now, because ${because}.`
}

/** What not secure means, and how long the choice counts (plain-choice.ts). */
export const PLAIN_RISK = 'Other people on this network could see or change what is sent.'
/** Only where a stop really can go out: see `stopGoes` in PrinterOpening.vue. */
export const STOP_GOES = "The emergency stop doesn't wait for this choice."
export function plainKept (name: string): string {
  return `If you connect anyway, this tab remembers it for ${name} at this address for up to 1 hour. In a new tab, or on another network, we ask again.`
}

/** What "Connect anyway" means, where it is offered away from the printer's page (the print picker). */
export const plainMeans = (name: string): string => `${PLAIN_RISK} ${plainKept(name)}`

/** The same after what would fix it: all that goes under the sentence there. */
export function insecureDetail (id: string | null | undefined, name: string): string {
  return `${whyWords(id, name).fix} ${plainMeans(name)}`
}
