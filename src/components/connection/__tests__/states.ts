import type { ConnectionRowsInput } from '../connection-rows'

/** Plain facts for one printer, Workshop M1 on this network, Auto, signed in and linked (frame 2.16a). */
export function facts (over: Partial<ConnectionRowsInput> = {}): ConnectionRowsInput {
  return {
    active: 'local',
    signedIn: true,
    linkedMine: true,
    shared: false,
    onThisNetwork: true,
    relayReachable: false,
    relaySessionUp: false,
    bluetoothSupported: true,
    bluetoothPaired: true,
    bleScan: { state: 'idle' },
    bluetoothCarrying: false,
    bluetoothLinkUp: false,
    attempt: null,
    drop: null,
    sessionMode: 'auto',
    defaultMode: 'auto',
    ...over
  }
}

/** The storyboard frames this layer builds, and the facts each one shows. */
export const FRAME_STATES: Record<string, { facts: ConnectionRowsInput, sharedBy?: string, name?: string }> = {
  2.16: { name: 'Studio M1', sharedBy: 'Alex', facts: facts({ active: 'cloud', relaySessionUp: true, linkedMine: false, shared: true, onThisNetwork: false, bluetoothPaired: false }) },
  '2.16a': { facts: facts() },
  '2.16b': { facts: facts({ relayReachable: true }) },
  '2.16c': { facts: facts({ signedIn: false, linkedMine: false }) },
  '2.16d': { facts: facts({ linkedMine: false }) },
  '2.16e': { facts: facts({ bluetoothPaired: false }) },
  '2.16f': { facts: facts({ active: null, attempt: 'lan' }) },
  '2.16g': { facts: facts({ active: null, drop: { route: 'lan', secondsLeft: 3 } }) },
  '2.16h': { facts: facts({ active: null, sessionMode: 'ble', bluetoothCarrying: true, onThisNetwork: true, relayReachable: true }) },
  '2.16k': { facts: facts({ bleScan: { state: 'pairing' } }) },
  '2.16l': { facts: facts({ bluetoothLinkUp: true }) }
}
