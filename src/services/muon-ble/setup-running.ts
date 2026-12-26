/**
 * Set-up's own Bluetooth, which link.ts's route state says nothing of: kept apart so that whoever has to ask need not
 * import set-up itself. services/muon-ble/setup.ts alone counts.
 */
export const setupLinks = { connecting: 0, open: 0 }

/** A set-up link is being made or is up. */
export const setupBluetooth = (): boolean => setupLinks.connecting > 0 || setupLinks.open > 0
