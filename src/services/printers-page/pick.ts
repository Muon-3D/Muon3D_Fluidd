import type { PrinterTile } from './model'

export type PickIntent = 'print' | 'queue' | 'upload'

export interface Pickability {
  ok: boolean;
  reason: string | null;
}

/**
 * Whether a printer tile can be picked for the chosen action (`print`, `queue` or `upload`),
 * and the plain-words reason shown under its name when it cannot.
 */
export function pickable (tile: PrinterTile, intent: PickIntent = 'print'): Pickability {
  if (tile.entry?.cloud?.role === 'viewer') {
    return { ok: false, reason: 'View only: ask the owner for print access' }
  }
  // Nobody has said yet whose printer it is (KAN-13412): the question stands on the tile.
  if (tile.entry?.newKey) return { ok: false, reason: 'Answer the question first' }
  if (tile.entry?.section === 'found') {
    const action = tile.entry.row?.action
    if (action === 'nearby-info' || (action === 'open-bluetooth' && tile.entry.route !== 'bluetooth')) {
      return { ok: false, reason: 'Connect over Bluetooth first' }
    }
  }
  if (tile.stale || (intent === 'print' && tile.startBlocked)) return { ok: false, reason: tile.label }
  switch (tile.state) {
    case 'ready':
      return { ok: true, reason: null }
    case 'printing':
      return intent === 'queue' || intent === 'upload'
        ? { ok: true, reason: null }
        : { ok: false, reason: 'Printing: choose Queue' }
    case 'paused':
      return intent === 'queue' || intent === 'upload'
        ? { ok: true, reason: null }
        : { ok: false, reason: 'Paused: choose Queue' }
    case 'error':
    case 'offline':
    case 'unconfirmed':
    case 'unreachable':
      return { ok: false, reason: tile.label }
    case 'connecting':
    case 'here':
    case 'reconnecting':
      return { ok: false, reason: 'Connecting…' }
    case 'locked':
      return { ok: false, reason: 'Ask for access' }
    case 'nearby':
      return { ok: false, reason: 'Connect over Bluetooth first' }
    case 'new':
      return { ok: false, reason: 'Set up first' }
  }
}
