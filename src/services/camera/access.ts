/** Wait for server.info and, on protected images, this connection's protection answer. */
export function cameraAccess (store: { getters: Record<string, any>, state: any }): 'checking' | 'locked' | 'owner' {
  if (store.getters['server/isMuonPrinter'] == null ||
    (store.getters['server/componentSupport']?.('muon_protection') && !store.state.protection?.status)) return 'checking'
  return store.getters['protection/isLocked'] ? 'locked' : 'owner'
}
