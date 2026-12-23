/**
 * The one place the "Share printers" button (and any Share… row) says what the person asked for
 * (storyboard 2.2 / 2.7 / 2.20). `ShareHost` (mounted once, in the shell) reads it and opens the
 * account-needed sheet signed out, or the share sheet signed in; nothing else owns that choice.
 *
 * The same ask can be made by address: `?share` (the printer open here, else the first you own)
 * or `?share=<printer id>`, so the page can be linked and survives a reload.
 */
import Vue from 'vue'

export interface ShareIntent {
  /** A share was asked for and is still open. */
  open: boolean;
  /** The printer to share (a console printer id), or null for "the one open here, else the first you own". */
  printerId: string | null;
  /** The displayed name when a card or printer page asked to share this specific printer. */
  printerName: string | null;
  /** The sharing centre for all your printers was asked for (the account menu). */
  centre: boolean;
}

export const shareIntent = Vue.observable<ShareIntent>({ open: false, printerId: null, printerName: null, centre: false })

/** Open Share. Call it from a button's click; no route change is needed. */
export function openShare (printerId: string | null = null, printerName: string | null = null): void {
  shareIntent.printerId = printerId
  shareIntent.printerName = printerName
  shareIntent.open = true
}

/** Open the sharing centre: every printer you own, in one place. */
export function openSharingCentre (): void {
  shareIntent.centre = true
}

export function closeSharingCentre (): void {
  shareIntent.centre = false
}

export function closeShare (): void {
  shareIntent.open = false
}

/** The `share` query value as an intent: `''` or `'1'` mean "default printer", anything else is a printer id. */
export function printerFromQuery (value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string' || raw === '' || raw === '1') return null
  return raw
}
