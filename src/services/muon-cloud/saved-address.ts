/**
 * Keeping a saved printer at the address it answers at (KAN-9478, KAN-12442). A saved entry is a memory of where a
 * printer was; when the same printer (by EndpointId) answers somewhere else, the entry moves there.
 */
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { discoveryState, pageIsSecure } from './discovery'
import { verifyLocalIdentity } from './identity-check'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { connectedByAddress, rememberByAddress } from './direct-address-state'
import { savedIsBeside } from './local-route'
import { mdnsHostFromName } from './ways-in'
import { printerName } from '@/services/secure-origin'

const hostOf = (url: string): string | null => {
  try { return new URL(url).hostname } catch { return null }
}

/** Saved at an address that goes stale when the printer moves: plain http, or a secure name with the address in it. */
const holdsAddress = (url: string): boolean => /^http:/i.test(url) || /^https:\/\/\d{1,3}(?:-\d{1,3}){3}\./i.test(url)

/**
 * The secure name a saved entry holds, or null. A name with an address written into it
 * (`192-168-2-3.<label>.muonlan.net`) goes stale with that address, so it is the stable name after it that is given.
 */
export function savedSecureName (saved: ReadonlyArray<{ apiUrl: string }> | undefined): string | null {
  for (const s of saved ?? []) {
    if (!/^https:/i.test(s.apiUrl)) continue
    const name = printerName(hostOf(s.apiUrl)?.replace(/^\d{1,3}(?:-\d{1,3}){3}\./, ''))
    if (name) return name
  }
  return null
}

/**
 * The printer answered at `instance`'s address: a saved entry for the same printer (matched by EndpointId) that holds
 * another address moves to the working one, so the stale address does not come back. It keeps the printer's own
 * `.local` name with it, which follows the printer when its address moves again. An entry at a secure name is never
 * moved off it to a plain address.
 */
export function moveSavedTo (instance: InstanceConfig, id: string | null | undefined): void {
  if (!id) return
  const want = id.toLowerCase()
  const beside = discoveryState.cloud.find(c => c.printerId.toLowerCase() === want)
  // An older entry has no EndpointId: it is this printer by an address the service lists, or its .local name.
  const named = (i: InstanceConfig) => !!instance.mdnsHost && (i.mdnsHost ?? mdnsHostFromName(i.name)) === instance.mdnsHost
  const mine = (store.state.config.instances as InstanceConfig[]).filter(i => i.endpointId
    ? i.endpointId.toLowerCase() === want
    : /^http:/i.test(i.apiUrl) && ((!!beside && savedIsBeside(i, beside)) || named(i)))
  for (const s of mine) {
    const changes: Partial<InstanceConfig> = {}
    if (holdsAddress(s.apiUrl) && s.apiUrl !== instance.apiUrl && (/^http:/i.test(s.apiUrl) || /^https:/i.test(instance.apiUrl))) {
      changes.apiUrl = instance.apiUrl
      changes.socketUrl = instance.socketUrl
    }
    if (instance.mdnsHost && s.mdnsHost !== instance.mdnsHost) changes.mdnsHost = instance.mdnsHost
    if (!Object.keys(changes).length) continue
    store.dispatch('config/relocateInstance', { apiUrl: s.apiUrl, sameAs: s.endpointId ?? '', changes: { ...changes, endpointId: s.endpointId ?? id } })
    // This browser opened it by its old address: a reload goes to the new one the same way.
    if (changes.apiUrl && /^http:/i.test(changes.apiUrl) && connectedByAddress(want, hostOf(s.apiUrl))) rememberByAddress(want, hostOf(changes.apiUrl))
  }
}

/** The secure names being proven, and when each was last tried: a name is asked again no sooner than a minute later. */
const proving = new Map<string, number>()
const PROVE_AGAIN_MS = 60_000

/**
 * KAN-11383: a saved printer at a plain address follows its printer to the secure name the service lists for the same
 * EndpointId, but only once the printer itself has said that id over that name (the certificate says who answers, and the
 * id is read from `/server/muon/identity`). A list row, a search hit or a plain-http answer is only a claim and saves
 * nothing. The hosted page asks only once the browser has already let it reach the local network, so no new prompt
 * comes from this. Returns the entries moved.
 */
export async function followSavedToSecure (): Promise<number> {
  if (document.visibilityState === 'hidden') return 0
  if (pageIsSecure() && discoveryState.lanAccess !== 'granted') return 0
  const now = Date.now()
  let moved = 0
  const saved = (store.state.config.instances as InstanceConfig[]).filter(i => !!i.endpointId && !i.active && !i.temporary && /^http:/i.test(i.apiUrl))
  await Promise.all(saved.map(async s => {
    const id = s.endpointId!.toLowerCase()
    const row = discoveryState.cloud.find(c => c.printerId.toLowerCase() === id && c.access !== 'locked')
    const name = secureNameOf({ secure_name: row?.secureName })
    if (!name) return
    const key = `${id}@${name}`
    if (now - (proving.get(key) ?? 0) < PROVE_AGAIN_MS) return
    proving.set(key, now)
    const verdict = await verifyLocalIdentity(`https://${name}`, [id])
    if (verdict.verdict !== 'match') return
    moveSavedTo({ name: s.name, apiUrl: `https://${name}`, socketUrl: `wss://${name}/websocket`, active: false, endpointId: id }, id)
    moved++
  }))
  return moved
}
