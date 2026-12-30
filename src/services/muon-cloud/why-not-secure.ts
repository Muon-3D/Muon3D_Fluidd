/**
 * Why a printer cannot be opened securely right now, in plain words (KAN-13413). Only what this page knows: what the
 * service lists for the printer, what its secure ways did in this open, and what the browser can do. A browser tells a
 * page very little about a connection that failed, so where the reason is not known the words say that.
 */
import { discoveryState } from './discovery'
import { cloudState } from './state'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { wtTargetById } from './wt-route'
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
  /**
   * The service sees it behind the same internet connection, and it answers from this computer neither by its name nor at
   * any of its addresses: behind another router or a hotspot, or on a network that keeps devices apart.
   */
  | 'elsewhere'
  | 'no-address'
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
    if (discoveryState.cloudFailed) return 'no-service'
    if (!discoveryState.cloudChecked) return 'pending'
    // Emptied and not read again yet: the network has just changed.
    return discoveryState.cloudAt ? 'not-here' : 'pending'
  }
  const { name, lan, here } = triesOf(want)
  // KAN-13413: a printer on a hotspot in the same office was "on this network" and "its Wi-Fi may be weak", for 26 s. The
  // service knows only that both leave through one internet connection. Known as soon as its addresses have been silent for
  // their whole time: its name, which can take three times as long, is not waited for.
  if (here === 'no' && lan !== 'up' && name !== 'reached' && name !== 'answered') return 'elsewhere'
  if (name === 'asking' || lan === 'asking') return 'pending'
  if (row.wt) {
    if (typeof window === 'undefined' || !('WebTransport' in window)) return 'old-browser'
    if (!wtTargetById(want)) return 'no-address'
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
    // "Probably": a network can also keep its own devices apart, and a browser is told no reason.
    case 'elsewhere': return {
      because: 'it is probably on another network than this device, such as a hotspot or a guest Wi-Fi',
      fix: `Connect this device to the same network as ${name}, or use Bluetooth near the printer${orLink}.`
    }
    // Why it holds none is not known here: it may never have had one, or it could not be renewed.
    case 'no-address': return {
      because: 'the printer reports no usable local address for the second secure connection on this network',
      fix: 'Connect both devices to the same network, then try again.'
    }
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

/** What is known of a printer the service lists here and this device can't reach (KAN-13413). */
export const elsewhereLine = (name: string): string =>
  `${name} can't be reached from here. It uses the same internet connection as this device, but it's probably on another network, such as a hotspot or a guest Wi-Fi.`

/** The sentence. "Can be opened" only once the printer has answered at its address. */
export function insecureLine (id: string | null | undefined, name: string, reached = true): string {
  // Not first of all a question of security: it can't be reached at all.
  if (whyNotSecure(id) === 'elsewhere') return elsewhereLine(name)
  const { because } = whyWords(id, name)
  return reached
    ? `${name} can be opened, but the connection won't be secure, because ${because}.`
    : `There is no secure connection to ${name} right now, because ${because}.`
}

export interface PageHead {
  title: string;
  /** One line under it, where the title leaves the person with a question. */
  line: string | null;
  /** Behind "Why?". */
  reason: string;
}

/**
 * The page's first look (Jack, 24 Dec 2026: at a glance). `unreachable`: it answers this device nowhere here. Then it "can't
 * be reached on this network", not "isn't on this network": a network that keeps its devices apart looks the same from here.
 */
export function pageHead (id: string | null | undefined, name: string, unreachable: boolean): PageHead {
  const why = whyNotSecure(id)
  const { because } = whyWords(id, name)
  const reason = why === 'elsewhere' ? elsewhereLine(name) : `${because[0].toUpperCase()}${because.slice(1)}.`
  if (unreachable) {
    return {
      title: `${name} can't be reached on this network`,
      line: why === 'elsewhere' ? "It's probably on another one, such as a hotspot or a guest Wi-Fi." : 'Check that it is on, and on the same network as this device.',
      reason
    }
  }
  return {
    title: why === 'pending' ? `No secure connection to ${name} yet` : `${name} can't be opened securely over this network`,
    line: null,
    reason
  }
}

/** What not secure means, and how long the choice counts (plain-choice.ts). */
export const PLAIN_RISK = "Others on this network could see or change what's sent."
/** Only where a stop really can go out: see `stopGoes` in PrinterOpening.vue. */
export const STOP_GOES = 'The emergency stop works either way.'
export function plainKept (name: string): string {
  return `If you connect anyway, this tab remembers it for ${name} at this address for up to 1 hour. In a new tab, or on another network, we ask again.`
}

/** What "Connect anyway" means, where it is offered away from the printer's page (the print picker). */
export const plainMeans = (name: string): string => `${PLAIN_RISK} ${plainKept(name)}`

/** The same after what would fix it: all that goes under the sentence there. */
export function insecureDetail (id: string | null | undefined, name: string): string {
  return `${whyWords(id, name).fix} ${plainMeans(name)}`
}
