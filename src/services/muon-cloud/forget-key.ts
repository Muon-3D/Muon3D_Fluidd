/**
 * Everything this browser keeps under a printer's key (KAN-13412), deleted once the person has said that its printer has a new
 * one (new-key.ts): nothing of it is carried over. Where it was reached, how it was last connected, a "Connect anyway", a chosen
 * route, sign-ins, notes. The saved entry itself is the caller's, and an account is never changed from here.
 */
import md5 from 'md5'
import type { InstanceConfig } from '@/store/config/types'
import { Globals } from '@/globals'
import { clearRelayChoice } from '@/services/secure-origin/hosted'
import { stopUsingBluetoothFor } from '@/services/muon-ble/link'
import { wtAuthKey } from './activate'
import { deferred } from './deferred-open'
import { forgetPlain, hostName, plainKey } from './plain-choice'
import { plainIsOver } from './plain-over'
import { chooseRouteMode } from './route-choice'
import { stopAsking } from './secure-head-start'
import { forgetBluetoothOnly } from './state'

/** Kept by the caller, or about both keys. */
const NOT_HERE = [Globals.LOCAL_INSTANCES_STORAGE_KEY, 'muon.newKeys']

/** What is left of a stored value without `id`: undefined where nothing is, the same value where it was not in it. */
function without (value: unknown, id: string): unknown {
  const is = (v: unknown) => typeof v === 'string' && v.toLowerCase() === id
  if (is(value)) return undefined
  if (Array.isArray(value)) return value.some(is) ? value.filter(v => !is(v)) : value
  if (!value || typeof value !== 'object') return value
  const all = Object.entries(value)
  const rest = all.filter(([key, v]) => !is(key) && !is(v) && !is((v as { endpointId?: unknown } | null)?.endpointId))
  return rest.length === all.length ? value : Object.fromEntries(rest)
}

/** Every item named after the key, and the key's part of those that keep one for each printer. */
function clean (store: Storage, id: string) {
  const names = Array.from({ length: store.length }, (_, i) => store.key(i)).filter((n): n is string => !!n && !NOT_HERE.includes(n))
  for (const name of names) {
    if (name.toLowerCase().includes(id)) {
      store.removeItem(name)
      continue
    }
    const text = store.getItem(name) ?? ''
    if (!text.toLowerCase().includes(id)) continue
    let value: unknown = text
    try { value = JSON.parse(text) } catch { /* plain text */ }
    const rest = without(value, id)
    if (rest === undefined) store.removeItem(name)
    else if (rest !== value) store.setItem(name, JSON.stringify(rest))
  }
}

/** `saved`: the entries that held the key. A sign-in is kept under an entry's address, or a key of its own. */
export function forgetKey (key: string, saved: InstanceConfig[] = []) {
  const id = key.toLowerCase()
  // Each by itself: one that fails keeps none of the others.
  const steps = [
    () => stopUsingBluetoothFor(id),
    () => forgetBluetoothOnly(id),
    () => clearRelayChoice(key),
    () => chooseRouteMode(id, 'auto'),
    () => plainIsOver(id),
    () => saved.forEach(s => forgetPlain(plainKey(null, hostName(s.apiUrl)))),
    () => stopAsking(id),
    () => { if (deferred.opening?.id.toLowerCase() === id) deferred.opening = null },
    () => { if (deferred.printer?.endpointId?.toLowerCase() === id) deferred.printer = null },
    () => {
      for (const name of new Set([wtAuthKey(id), ...saved.flatMap(s => [s.authKey, s.apiUrl])])) {
        if (name) for (const kind of ['user-token', 'refresh-token']) localStorage.removeItem(`${kind}-${md5(name)}`)
      }
    },
    () => clean(localStorage, id),
    () => clean(sessionStorage, id)
  ]
  for (const step of steps) {
    try { step() } catch (error) { console.error('What was kept under an old printer key could not all be deleted', error) }
  }
}
