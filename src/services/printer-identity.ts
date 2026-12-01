/**
 * One identity for "the printer Control is on", stable across a Bluetooth reconnect (which rewrites the address and
 * passes through not-ready) and different between printers (KAN-7617). In order: the cloud printer id (Bluetooth and
 * Muon3D sessions), then the saved printer's EndpointId (a LAN printer that published one), then its address (a LAN
 * printer by address only, where the address is the printer).
 */
interface StoreLike {
  state: { config?: { apiUrl?: string } };
  getters: Record<string, any>;
}

export function printerIdentity (store: StoreLike, cloudPrinterId: string | null | undefined): string {
  if (cloudPrinterId) return `cloud:${cloudPrinterId.toLowerCase()}`
  const endpointId = store.getters?.['config/getCurrentInstance']?.endpointId
  if (endpointId) return `endpoint:${String(endpointId).toLowerCase()}`
  return `address:${store.state.config?.apiUrl ?? ''}`
}
