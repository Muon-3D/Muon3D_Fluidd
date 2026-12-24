import consola from 'consola'
import Vue from 'vue'
import { currentPrinterAccess } from '@/services/muon-access/api'
import { parsePermissions, permissionsPath } from '@/services/permissions/api'
import { mayRestartUpdate } from '@/services/permissions/presets'
import { refreshDevMode } from '@/services/dev-mode/state'
import store from '@/store'
import { selectedSettingsKey } from '@/services/settings/printer'
import { deviceOffline } from '@/services/connection/network'
import { gateState, keep } from './state'

export { MUON_COMPONENTS, muonFromComponents } from './components'
export { gateState, resetGates, valueFor } from './state'

/**
 * Shared gates for Settings pages. They only read what Control already
 * knows; they decide nothing the printer does not also enforce.
 *
 * Every answer belongs to the printer it was asked of. A reply is kept only
 * if no reset happened and the active printer is still the one asked.
 */

function stale (epoch: number, key: string): boolean {
  return gateState.epoch !== epoch || selectedSettingsKey(store) !== key
}

/**
 * Whether this client may manage access on the active printer: the printer
 * reports `protection: allowed`. A refusal (403), a server error, a
 * timeout, or no muon_access leaves it unknown, and unknown is never shown
 * as permitted.
 *
 * Not "is the account owner": the printer also allows it to any admin, to
 * the panel, to local addresses and to gateway callers with no level.
 */
export async function refreshCanManageAccess (): Promise<void> {
  const key = selectedSettingsKey(store)
  if (key === null || gateState.checking.manage) return
  const epoch = gateState.epoch
  gateState.checking.manage = true
  try {
    const actions = await currentPrinterAccess().capabilities()
    if (stale(epoch, key)) return
    keep('manage', key, actions.protection === 'allowed')
  } catch (err) {
    consola.debug('Access management is not known on this printer:', err)
    if (!stale(epoch, key)) keep('manage', key, null)
  } finally {
    if (gateState.epoch === epoch) {
      gateState.checking.manage = false
      // A switch dropped the reply. Ask the new printer.
      if (selectedSettingsKey(store) !== key) refreshCanManageAccess()
    }
  }
}

/**
 * Developer mode on the active printer, from this request's own answer. The
 * shared devModeState is one global that keeps another printer's value, so
 * it is neither read nor cleared here.
 */
let devAskFailedIn = -1

export async function refreshGateDevMode (): Promise<void> {
  const key = selectedSettingsKey(store)
  if (key === null || gateState.checking.dev) return
  // No network: the printer cannot answer, and asking again only repeats the failure (KAN-9446).
  if (deviceOffline()) return
  // Asked once per connection: a failed ask is not repeated until a reset (a socket close or printer switch)
  // starts the next one, however often the pages ask again (KAN-9446).
  if (devAskFailedIn === gateState.epoch) return
  const epoch = gateState.epoch
  gateState.checking.dev = true
  try {
    // This request's own answer, never the shared devModeState, which keeps
    // another printer's value and a late reply from it.
    const enabled = await refreshDevMode()
    if (stale(epoch, key)) return
    if (enabled === null) devAskFailedIn = epoch
    keep('dev', key, enabled)
  } finally {
    if (gateState.epoch === epoch) {
      gateState.checking.dev = false
      if (selectedSettingsKey(store) !== key) refreshGateDevMode()
    }
  }
}

/**
 * What each permission setting is on the active printer, and whether this
 * client is one of the people it is shared with, so a page can hide what a
 * non-owner may not do (KAN-3606). The printer enforces every value; this
 * only keeps the controls out of sight. A failed read leaves it unknown, and
 * unknown never hides anything.
 */
export async function refreshGatePermissions (managed: boolean): Promise<void> {
  const key = selectedSettingsKey(store)
  if (key === null || gateState.checking.perms) return
  const epoch = gateState.epoch
  gateState.checking.perms = true
  try {
    const response = await Vue.$httpClient.get(permissionsPath(managed), { validateStatus: () => true })
    if (stale(epoch, key)) return
    const list = response.status >= 200 && response.status < 300 ? parsePermissions(response.data) : null
    let shared: boolean | null = null
    try {
      const level = (await currentPrinterAccess().get()).you.level
      shared = level === 'member' || level === 'admin'
    } catch {
      // A printer without access settings has no shared people: unknown.
    }
    if (stale(epoch, key)) return
    keep('perms', key, list ? Object.fromEntries(list.knobs.map(k => [k.id, k.value])) : null)
    keep('shared', key, shared)
    keep('restart', key, mayRestartUpdate(list, managed, shared))
  } catch (err) {
    consola.debug('Permission settings are not known on this printer:', err)
  } finally {
    if (gateState.epoch === epoch) {
      gateState.checking.perms = false
      if (selectedSettingsKey(store) !== key) refreshGatePermissions(managed)
    }
  }
}
