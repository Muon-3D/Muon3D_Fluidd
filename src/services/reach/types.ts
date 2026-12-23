/** What `plan` is told and what it answers (KAN-12771). Plain data only: no store, no browser calls. */

/**
 * - `current`: the session already open.
 * - `direct`: the printer's address, from a page a printer serves.
 * - `secure-name`: its own https name. `webtransport`: the secure way without the name.
 * - `muon3d`, `bluetooth`.
 * - `plain`: its address on this network without encryption, from the https page.
 */
export type Way = 'current' | 'direct' | 'secure-name' | 'webtransport' | 'muon3d' | 'bluetooth' | 'plain'

/**
 * Who is asking. A reload, the address bar and a page start are one asker: they share their code
 * (`services/printer-pages`).
 */
export type Asker =
  | 'account-card'
  | 'saved-card'
  | 'found-tile'
  | 'connect-locally'
  | 'pick-muon3d'
  | 'pick-bluetooth'
  | 'reload'
  | 'automatic-move'
  | 'signed-out'
  | 'print'

export type HeldMode = 'auto' | 'lan' | 'cloud' | 'ble'

export interface PlanPrinter {
  /** Its session is open and ready now. For a saved card: it is the chosen printer (openLocalEntry). */
  open: boolean;
  /** The account holds it, or null. `relayJustLost`: its relay dropped under the session a moment ago. */
  account: { online: boolean, relayJustLost?: boolean } | null;
  secureName: string | null;
  /** The service or the printer listed a WebTransport way to it on this network. */
  webTransport: boolean;
  /** The secure name was slow on this network within the last day. */
  slowName?: boolean;
  /** For a page a printer serves: the address to open it at, or null. */
  address: string | null;
  /** It answered this page's own search of the network. */
  answering?: boolean;
  /** Its private addresses and `.local` names, to try without encryption. */
  plain: {
    /** From every source: saved, beside this browser, reported by the printer, its name. */
    known: string[];
    /** Only those the service lists beside this browser. */
    listed: string[];
  };
  /** The person pressed the button that says "without encryption" for it. */
  plainChosen: boolean;
  /** This browser opened it that way before (or that button was just pressed). */
  openedPlainBefore: boolean;
  /** `heard`: over Bluetooth just now. `granted`: a device this browser may already use. */
  bluetooth: 'heard' | 'granted' | null;
  /** The account's list says offline and Bluetooth is the one thing that hears it. */
  onlyHeardOverBluetooth?: boolean;
  held: {
    /** The route menu's choice in this tab, or null when none was recorded. */
    mode: HeldMode | null;
    /** "Through Muon3D" was chosen for it in this tab. */
    relay: boolean;
    /** The session is meant to be carried over Bluetooth. */
    bluetooth: boolean;
  };
  /** How it was saved, when the reload opens a saved entry (also an account's printer saved by its name). */
  savedAs?: 'secure-name' | 'plain' | null;
  /** The route the open session is on: an automatic move only goes up from it, and a held route must match it. */
  movingFrom?: 'lan' | 'cloud' | 'ble' | null;
}

export interface PlanBrowser {
  /** The https page, as against one a printer serves. */
  hosted: boolean;
  /** The page's own host name. */
  pageHost: string;
  /** The local-network permission; `unsupported` where this browser cannot ask a plain address from https. */
  localNetwork: 'granted' | 'prompt' | 'denied' | 'unsupported';
  webTransport: boolean;
  bluetooth: boolean;
  radioOff?: boolean;
  offline?: boolean;
}

export interface Try {
  way: Way;
  /** The name or address, where the way has one. */
  target: string | null;
  /** For a way started beside the one before it: how long that one has alone. Otherwise 0. */
  startAfterMs: number;
  /** Runs beside the try before it rather than after it failed. */
  beside?: true;
  /** The longest the try is waited for; null where the dial sets its own. */
  limitMs: number | null;
  /** What it takes first. `permission`: the browser asks the person. `consent`: Muon asks. */
  needs: 'nothing' | 'permission' | 'consent';
  /** Only if an earlier try ended like this. */
  when?: 'name-was-slow' | 'not-on-webtransport';
  /** Also only where the secure name went unanswered or answered with an error: not blocked, not failed to open. */
  nameGate?: true;
  why: string;
}

export interface Skip {
  way: Way;
  why: string;
}

export interface Plan {
  tries: Try[];
  skipped: Skip[];
  /** When nothing opens it, the question about `muon3d.local`, or the plain-connection button. */
  thenAsk: boolean;
}
