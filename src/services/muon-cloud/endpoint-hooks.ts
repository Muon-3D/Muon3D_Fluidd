/**
 * Hooks between the tab's link endpoint (iroh.ts) and the modules that use it
 * (KAN-2531). iroh.ts must not import pairing, setup or state (they import it),
 * so they register here instead. This module imports nothing.
 */

const busyChecks = new Set<() => boolean>()
const reboundListeners = new Set<(except: string) => void>()
const replacingListeners = new Set<() => void>()

/** A module whose work would be cut by replacing the endpoint (a pairing, a Bluetooth setup) says so here. */
export function registerEndpointBusy (check: () => boolean): () => void {
  busyChecks.add(check)
  return () => { busyChecks.delete(check) }
}

/** True while any registered user of the endpoint is mid-way through something a rebind would end. */
export function endpointBusy (): boolean {
  for (const check of busyChecks) {
    try {
      if (check()) return true
    } catch { /* a broken check never blocks a connect */ }
  }
  return false
}

/**
 * Runs just before the endpoint is closed to be replaced, so a module that holds
 * links on it can tell their closing from a drop (KAN-2531, #370).
 */
export function onEndpointReplacing (listener: () => void): () => void {
  replacingListeners.add(listener)
  return () => { replacingListeners.delete(listener) }
}

/** Tells every listener the endpoint is about to be closed to be replaced. */
export function notifyEndpointReplacing (): void {
  for (const listener of replacingListeners) {
    try {
      listener()
    } catch (error) {
      console.warn(`muon-link: a replacing listener failed: ${(error as Error)?.message ?? error}`)
    }
  }
}

/** Runs after an explicit Bluetooth connect replaced the endpoint; `except` is the printer it was for. */
export function onEndpointRebound (listener: (except: string) => void): () => void {
  reboundListeners.add(listener)
  return () => { reboundListeners.delete(listener) }
}

/** Tells every listener the endpoint was replaced. One listener failing never stops the others. */
export function notifyEndpointRebound (except: string): void {
  for (const listener of reboundListeners) {
    try {
      listener(except)
    } catch (error) {
      console.warn(`muon-link: a rebind listener failed: ${(error as Error)?.message ?? error}`)
    }
  }
}

/** Tests only: forget every registration. */
export function resetEndpointHooks (): void {
  busyChecks.clear()
  reboundListeners.clear()
  replacingListeners.clear()
}

/** Said when Muon3D cannot be the route: nobody is signed in, or the printer is not on the account (KAN-7616). */
export const NO_CLOUD_ROUTE = 'Muon3D is not a way in to this printer from here: you are signed out, or it is not linked to your account. Connect over Bluetooth or the local network.'

const cloudRouteGates = new Set<(printerId: string) => boolean>()

/** state.ts says here when the console can be a route to a printer at all: a session, and the printer on the account. */
export function registerCloudRouteGate (gate: (printerId: string) => boolean): () => void {
  cloudRouteGates.add(gate)
  return () => { cloudRouteGates.delete(gate) }
}

/** False when a registered gate says no session and no link make the Muon3D route impossible for `printerId`. */
export function cloudRouteOpen (printerId: string): boolean {
  for (const gate of cloudRouteGates) {
    try {
      if (!gate(printerId)) return false
    } catch { /* a broken gate never blocks a connect */ }
  }
  return true
}

const relaySessionChecks = new Set<(printerId: string, sinceMs?: number) => boolean>()

/** state.ts says here when the relay session to `printerId` is up (SPEC 21.12). */
export function registerRelaySessionCheck (check: (printerId: string, sinceMs?: number) => boolean): () => void {
  relaySessionChecks.add(check)
  return () => { relaySessionChecks.delete(check) }
}

/** True while a registered check says the relay session to `printerId` is up (SPEC 21.12). */
export function relaySessionUp (printerId: string): boolean {
  for (const check of relaySessionChecks) {
    try {
      if (check(printerId)) return true
    } catch { /* a broken check never breaks the label */ }
  }
  return false
}

/** True while a registered check says the relay session to `printerId` answered after `sinceMs` (SPEC 21.12). */
export function relaySessionUpSince (printerId: string, sinceMs: number): boolean {
  for (const check of relaySessionChecks) {
    try {
      if (check(printerId, sinceMs)) return true
    } catch { /* a broken check never breaks the label */ }
  }
  return false
}

let accountHolds: ((printerId: string) => Promise<boolean>) | null = null

/** state.ts says here whether the signed-in account holds `printerId`, once the account's printers are known. */
export function registerAccountHolds (check: (printerId: string) => Promise<boolean>): () => void {
  accountHolds = check
  return () => { if (accountHolds === check) accountHolds = null }
}

/** Whether the account holds `printerId`, so Muon3D or its secure name is its way in (KAN-12442). False with nothing registered. */
export async function heldByAccount (printerId: string): Promise<boolean> {
  return await accountHolds?.(printerId).catch(() => false) ?? false
}
