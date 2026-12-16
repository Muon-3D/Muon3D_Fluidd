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
let activeId: string | undefined

export function stopGeneration () { return generation }

/** Revoke immediately, including when the session stops delivering route events. */
export function stopRouteChanged (id: string, connected = true) {
  if (activeId && activeId === id.toLowerCase()) return refreshStopAccess(true, connected, id)
}

export function confirmViewerStop () {
  return refreshStopAccess(true, true, activeId)
}

export async function refreshStopAccess (viewer: boolean, connected: boolean, id?: string | null) {
  const mine = ++generation
  activeId = viewer && connected ? id?.toLowerCase() : undefined
  stopAccess.viewer = viewer
  stopAccess.allowed = false
  if (!viewer || !connected) return false
  try {
    const { data } = await Vue.$httpClient.get('/muon-link/network/settings', { timeout: 4000 })
    if (mine === generation) stopAccess.allowed = viewerStopAllowed(data)
  } catch { /* No confirmed local permission. */ }
  return mine === generation && stopAccess.allowed
}
