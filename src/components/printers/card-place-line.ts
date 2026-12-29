import type { PrinterTile } from '@/services/printers-page/model'

/** The few connection facts the line reads; `ConnectionFacts` satisfies it. */
export interface PlaceLineFacts {
  onThisNetwork: boolean;
}

/**
 * The place a printer lives: its own location, when one is set. The group name is not used: it is free text the user
 * typed, already shown as the heading above the card, and reads badly after "at the".
 */
export function placeOf (tile: Pick<PrinterTile, 'location'>): string | null {
  return (tile.location ?? '').trim() || null
}

/**
 * The detail line under a card's status (frame 2.18). Read-only: it reads what the tile and the connection facts
 * already hold and starts nothing. Null when there is nothing more to say.
 */
export function placeLine (tile: Pick<PrinterTile, 'state' | 'location' | 'groupName' | 'detail' | 'heaterLines'> & Partial<Pick<PrinterTile, 'job'>>, facts: PlaceLineFacts): string | null {
  // A tile that already says how it is reached ("Nearby · Bluetooth", KAN-2528; "Connected · Bluetooth") keeps that: it is the more exact line.
  if (tile.state === 'nearby' && !facts.onThisNetwork) return /^(Nearby|Connected) ·/.test(tile.detail ?? '') ? null : 'Nearby · not on this network'
  const place = placeOf(tile)
  const location = tile.state === 'ready' && place ? `Ready · at the ${place}` : null
  if (tile.heaterLines?.length) return [...tile.heaterLines, location || tile.job?.file || (tile.state === 'ready' ? 'Ready' : tile.detail)].filter(Boolean).join(' · ')
  if (location) return location
  return null
}
