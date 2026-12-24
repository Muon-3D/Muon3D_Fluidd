/**
 * What a printer that no account holds here is called, by its own word (KAN-13766).
 *
 * The radio has room for a few letters: Wellie's list entry said "M1", so the page did, and its address was /m1-c120. The
 * printer says its whole name as soon as it answers. So the page asks for it before it has an address, where the radio gave
 * none, and takes it whenever it comes.
 */
import { bluetoothOnly, cloudState, rememberBluetoothOnly } from '@/services/muon-cloud/state'
import { normalId } from '@/services/muon-cloud/ids'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { modelOnlyName, titleWords } from '@/util/printer-name'
import { namesHere } from './names-here'

namesHere.list = () => [
  ...cloudState.printers.map(p => p.name),
  ...discoveryState.cloud.map(p => p.name),
  ...Object.values(bluetoothOnly.names)
].filter((n): n is string => !!n)

/** The page waits this long for a name before it opens with what it has. */
export const NAME_WAIT_MS = 1_500

const held = (id: string): boolean => cloudState.printers.some(p => normalId(p.id) === normalId(id))

/** Takes the name a printer gives itself (`/server/muon/identity`), with its four last letters, which tell two of a name apart. */
export function nameItself (id: string, identity: unknown): void {
  const { name, suffix, endpoint_id: says } = (identity ?? {}) as { name?: unknown, suffix?: unknown, endpoint_id?: unknown }
  // Another printer's word is not this one's name.
  if (typeof says === 'string' && says && normalId(says) !== normalId(id)) return
  // One it was born with comes in small letters ("wellie"); one its owner typed stays as typed.
  const given = typeof name === 'string' ? name.trim() : ''
  const own = /^[a-z0-9-]+$/.test(given) ? titleWords(given) : given
  const end = typeof suffix === 'string' && /^[0-9a-f]{4}$/i.test(suffix.trim()) ? suffix.trim().toLowerCase() : ''
  const known = bluetoothOnly.names[normalId(id)]
  if (!own || modelOnlyName(own) || known === undefined || held(id)) return
  const whole = end && !own.toLowerCase().endsWith(end) ? `${own} · ${end}` : own
  if (known !== whole) rememberBluetoothOnly(id, whole)
}

/** Asks for the name, and waits a moment for it only where nothing better than the model is known. Never fails an open. */
export async function askOwnName (id: string, fetchPath: (path: string) => Promise<Response>): Promise<void> {
  const known = bluetoothOnly.names[normalId(id)]
  if (known === undefined || held(id)) return
  const asked = (async () => {
    const response = await fetchPath('/server/muon/identity')
    if (!response.ok) return
    const body = await response.json() as { result?: unknown } | null
    nameItself(id, body?.result ?? body)
  })().catch(() => {})
  if (modelOnlyName(known)) await Promise.race([asked, new Promise(resolve => setTimeout(resolve, NAME_WAIT_MS))])
}
