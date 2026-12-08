/**
 * When Control offers to link a printer to the account (I-879, KAN-9190; decision D-270).
 *
 * Linking stays optional and never blocks a connection. After a local connect to a printer that says, explicitly, that
 * it is linked to nobody, a signed-in person gets one dismissible line. "Not now" hides it for that printer in this
 * browser. The whole rule is `shouldOfferLink`, so it can change in one place.
 */
import type { LinkedTo } from './directory'

export interface LinkOfferPrinter {
  /** The id the printer is known by (its EndpointId), or null when it does not say. */
  id: string | null;
  /** Who it is linked to, from its own identity or the service's list. Only 'none' is an explicit "nobody". */
  linkedTo: LinkedTo;
  /** Control is connected to it locally now. */
  connectedLocally: boolean;
}

export interface LinkOfferSession {
  signedIn: boolean;
  /** "Not now" was pressed for this printer in this browser. */
  dismissed: boolean;
}

export function shouldOfferLink (printer: LinkOfferPrinter, session: LinkOfferSession): boolean {
  return session.signedIn && !session.dismissed && !!printer.id && printer.connectedLocally && printer.linkedTo === 'none'
}

const key = (id: string) => `muon-link-offer-dismissed:${id.toLowerCase()}`

export function linkOfferDismissed (id: string | null): boolean {
  if (!id) return false
  try { return localStorage.getItem(key(id)) === '1' } catch { return false }
}

export function dismissLinkOffer (id: string) {
  try { localStorage.setItem(key(id), '1') } catch { /* private mode: it shows again next time */ }
}
