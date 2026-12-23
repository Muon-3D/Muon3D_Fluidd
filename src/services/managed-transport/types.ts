/** Shared browser transport contract for direct and managed Moonraker traffic. */
export interface PrinterSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
}

export const PRINTER_SOCKET_OPEN = 1

export type UploadProgress = (sent: number, total: number) => void

/**
 * The reason to abort a request with when it must not arrive after all (an emergency stop nobody answered, KAN-12607).
 * An aborted request may still be on its way over a connection that has gone quiet, and is delivered if the path comes
 * back: aborted with this, a request that already went out takes that connection down with it.
 */
export class RequestExpired extends Error {
  constructor () {
    super('No answer in time')
    this.name = 'RequestExpired'
  }
}

export interface PrinterTransport {
  /** `sending` is called as the request leaves, after any dial: a transport that never calls it sent nothing. */
  fetch(path: string, init?: RequestInit, progress?: UploadProgress, sending?: () => void): Promise<Response>;
  openWebSocket(path: string): Promise<PrinterSocket>;
  close(): void;
}

export type ManagedTransportContractVersion = 'managed-iroh/v1'

export type ManagedTransportUsage =
  | 'IdleStatus'
  | 'Http'
  | 'WebSocket'
  | 'Upload'
  | 'Camera'
  | 'CameraLow'
  | 'CameraMedium'
  | 'CameraHigh'

export type ManagedTransportRequestUsage = Exclude<
  ManagedTransportUsage,
  'IdleStatus' | 'WebSocket'
>

export type ManagedTransportConnection =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'unavailable'
  | 'closed'

export interface ManagedTransportStatus {
  contractVersion: ManagedTransportContractVersion;
  connection: ManagedTransportConnection;
  usage: ManagedTransportUsage;
}

/**
 * Secure output of the managed service's selected-printer handoff. Fleet and
 * display models contain only printer IDs; relay/session data begins here.
 * Encryption and endpoint keys remain opaque and are not part of this browser
 * contract.
 */
export interface AuthorizedManagedRelaySession {
  contractVersion: ManagedTransportContractVersion;
  sessionId: string;
  tenantId: string;
  printerId: string;
  relayUrl: string;
  expiresAt: string;
  /**
   * True for a session this page made itself because the console gave no
   * grant (KAN-1253: opening over Bluetooth). Nothing authorised it: it only
   * names the relay and printer to dial, and the printer decides admission.
   * No code may treat such a session as proof of access.
   */
  grantless?: boolean;
  /**
   * KAN-9638: false on a grantless session no new handoff can turn into a
   * grant: the printer is off this account, or the cloud is out of reach. A
   * refusal on it is then the printer's answer, so the relay is never retired
   * for it (that rebuilt the endpoint and hung up Bluetooth). Unset means a
   * new handoff may still bring a grant (an owner whose ask missed the grace).
   */
  regrantable?: boolean;
}

export interface ManagedIrohRelay {
  fetch(path: string, init?: RequestInit, progress?: UploadProgress, sending?: () => void): Promise<Response>;
  openWebSocket(path: string): Promise<PrinterSocket>;
  close(): void;
  /** True once the relay closed itself; the transport then dials a new one. */
  readonly closed?: boolean;
}

/** Contract supplied by a future browser Iroh integration, not an Iroh proof. */
export interface ManagedIrohEndpoint {
  openRelay(session: AuthorizedManagedRelaySession): Promise<ManagedIrohRelay>;
  close(): void;
}

export interface ManagedIrohTransportOptions {
  authorizedSession: AuthorizedManagedRelaySession;
  createEndpoint: () => Promise<ManagedIrohEndpoint>;
  /** A fresh handoff, for when dials keep failing with the one it has. */
  reauthorize?: () => Promise<AuthorizedManagedRelaySession>;
  /**
   * A fresh handoff ahead of an ordinary redial (best effort: it may refuse or
   * be skipped, and the redial then goes out with the session it has). Falls
   * back to `reauthorize`.
   */
  regrant?: () => Promise<AuthorizedManagedRelaySession>;
  /** Changes whenever the console saw the printer go offline and come back: the grant in hand is then suspect. */
  presenceEpoch?: () => number;
  onStatusChange?: (status: ManagedTransportStatus) => void;
}

export interface LocalPrinterSelection {
  kind: 'local';
}

/** Safe display-side selection: deliberately excludes relay/session fields. */
export interface ManagedPrinterSelection {
  kind: 'managed-iroh';
  printerId: string;
}

export type PrinterTransportSelection = LocalPrinterSelection | ManagedPrinterSelection
