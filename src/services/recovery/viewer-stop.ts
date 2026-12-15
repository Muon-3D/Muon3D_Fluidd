import Vue from 'vue'

/** The gate classifies the actual request. A direct WAN connection is remote too. */
export function viewerStopAllowed (settings: unknown): boolean {
  const rules = settings as { current_path?: unknown, viewer_estop_local?: unknown } | null
  return rules?.viewer_estop_local === true && (rules.current_path === 'ble' || rules.current_path === 'local')
}

export function canStop (viewer: boolean, allowed: boolean): boolean {
  return !viewer || allowed
}

export const stopAccess = Vue.observable({ viewer: false, allowed: false })
let generation = 0

export async function refreshStopAccess (viewer: boolean, connected: boolean) {
  const mine = ++generation
  stopAccess.viewer = viewer
  stopAccess.allowed = false
  if (!viewer || !connected) return
  try {
    const { data } = await Vue.$httpClient.get('/muon-link/network/settings', { timeout: 4000 })
    if (mine === generation) stopAccess.allowed = viewerStopAllowed(data)
  } catch { /* No confirmed local permission. */ }
}
