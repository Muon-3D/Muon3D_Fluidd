/**
 * One row of the printer directory (directory.ts), as every list, card and menu shows it. Types only, in a file of their own:
 * what the directory is made with (new-key.ts) reads them too.
 */
import type { InstanceConfig } from '@/store/config/types'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import type { ForeignPrinterRecord, ForeignStatus } from '@/services/foreign-printers/types'
import type { CloudPrinter } from './api'
import type { CloudNearbyPrinter, LanPrinter } from './discovery'
import type { SearchRow } from './searchRows'

/**
 * What the status icon says:
 * - `online`: it answered, and Klipper is ready.
 * - `printing`, `paused`: as Klipper says.
 * - `connecting`: being reached now.
 * - `searching`: no answer yet, and the search is still running.
 * - `offline`: no answer.
 * - `error`: it answered, and Klipper is not ready, or the connection failed.
 * - `locked`: it answered, and wants a sign-in or refuses this browser.
 * - `available`: found, and its state was not read (Discovery rows).
 * - `nearby`: not reachable by any other way, but its Bluetooth advert was heard
 *   in the last 30 s, so it is here and Bluetooth can open it (KAN-2528).
 */
export type PrinterHealth =
  'online' | 'printing' | 'paused' | 'connecting' | 'reconnecting' | 'searching' | 'offline' | 'error' | 'locked' | 'available' | 'nearby' | 'unconfirmed'

export type DirectorySection = 'cloud' | 'local' | 'found' | 'foreign'

/** Who the printer is linked to, as far as this browser knows. */
export type LinkedTo = 'mine' | 'other' | 'none' | 'unknown'

/** A saved key and the new one of a printer that may be the same, set up again (new-key.ts). */
export interface NewKeyQuestion { from: string, to: string }

export interface DirectoryEntry {
  key: string;
  section: DirectorySection;
  name: string;
  endpointId: string | null;
  health: PrinterHealth;
  dated?: boolean;
  /**
   * The console has lost it and its advert is heard: Bluetooth is the first way in (KAN-2528). `health` is what the card says
   * and follows the evidence. What a press does first does not change with the card's words (KAN-14760).
   */
  radioFirst?: boolean;
  /** The line under the name. */
  detail: string;
  /** Its address on this network now, when it answered on one. */
  host: string | null;
  /** Which connection Fluidd is showing it through now. */
  active: 'cloud' | 'local' | null;
  linkedTo: LinkedTo;
  cloud?: CloudPrinter;
  /** Saved entries for this printer. More than one when it was saved at several addresses. */
  saved: InstanceConfig[];
  lan?: LanPrinter;
  /** Heard over Bluetooth. */
  nearby?: NearbyPrinter;
  /**
   * The service's nearby entry for the same EndpointId (never matched by name). It is the fresher address: a saved or
   * account entry keeps the row, and carries this one's secure name and local addresses (KAN-9478).
   */
  beside?: CloudNearbyPrinter;
  /** Where a locked printer answered on this network, for the emergency stop alone (KAN-12749): never shown. */
  stopOnly?: string;
  /** The transport Fluidd is really using for it, when that is Bluetooth (I-133). */
  route?: 'bluetooth';
  /**
   * Nothing has asked this printer for its status, because the browser has not let the page reach it (KAN-12442): the
   * state of that permission. A printer nobody asked is not one that did not answer.
   */
  unasked?: PermissionState | 'unknown';
  /** The service sees it behind the same internet connection, and it can't be reached from this browser (KAN-13413). */
  elsewhere?: boolean;
  /** Discovery only: the row the welcome page would show, with its action. */
  row?: SearchRow;
  foreign?: { record: ForeignPrinterRecord, status: ForeignStatus | null };
  /** With no EndpointId: the key its emergency stop goes by as well, while the person has yet to say which printer it is (KAN-13412). */
  stopId?: string;
  /** Its `stopId` is a guess: that printer was never met at this entry's address (`InstanceConfig.stopGuess`). */
  stopGuess?: true;
  /** Its `stopId` was saved by the entry's own network name (`InstanceConfig.stopOwn`). */
  stopOwn?: true;
  /** The EndpointId is that of the printer at the saved address. Whether that is the one that was saved, the person has yet to say. */
  unsure?: true;
  /** With no EndpointId: the printers the person said it is not. One may have its address. */
  notSame?: string[];
  /** Entries of this printer's own network name whose key answers nowhere: drawn in this card, never joined to it (new-key.ts). */
  older?: DirectoryEntry[];
  /** Whether it is the printer of the first of them that nobody has been asked about, set up again: the person says. */
  newKey?: NewKeyQuestion;
}
