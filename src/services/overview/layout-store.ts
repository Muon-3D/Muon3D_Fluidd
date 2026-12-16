import { defaultLayout, layoutKey, readLayout, serverLayoutKey, type OverviewLayout, type TileDefault } from './layout'

/** What is written, in the browser and in the printer's settings. */
/**
 * Version 2 (I-542) is the page with Hotend, Bed, Position and Print mode in one row and
 * Quick commands across the bottom. A copy saved before it (version 1) predates that row,
 * so it is not read: the new default shows once, with a notice (see `staleLayout`), and
 * the person's next save, or "Keep this layout", writes the new version.
 */
export const LAYOUT_VERSION = 2
export interface SavedLayout extends OverviewLayout { version: typeof LAYOUT_VERSION; savedAt: number }
/** Whose layout, on which printer, and of which page ('overview' when not said). */
export interface LayoutContext { accountId: string | null; printerId: string | null; page?: string }
type Storage_ = Pick<Storage, 'getItem' | 'setItem'>

/** The first version-2 row (Hotend 2, Bed 2, Position 3, Print mode 5 columns). Jack, 7 Dec (KAN-9068): the four are equal. */
const UNEVEN_ROW = new Map<string, number>([['hotend', 2], ['bed', 2], ['position', 3], ['mode', 5]])

/**
 * Rewrites the untouched first version-2 row (2/2/3/5, 1 row high) to 3/3/3/3 before `readLayout`
 * snaps obsolete spans (otherwise `mode: 5` would snap to M = 6). Any resized, repeated or
 * incomplete row is left alone.
 */
export function evenTopRow (raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const rawTiles = (raw as { tiles?: unknown }).tiles
  if (!Array.isArray(rawTiles)) return raw
  const seen = new Set<string>()
  for (const entry of rawTiles) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const { id, span, rows } = entry as { id?: unknown; span?: unknown; rows?: unknown }
    if (typeof id !== 'string' || !UNEVEN_ROW.has(id)) continue
    if (seen.has(id) || span !== UNEVEN_ROW.get(id) || rows !== 1) return raw
    seen.add(id)
  }
  if (seen.size !== UNEVEN_ROW.size) return raw
  return {
    ...raw,
    tiles: rawTiles.map(entry => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
      const id = (entry as { id?: unknown }).id
      return typeof id === 'string' && UNEVEN_ROW.has(id) ? { ...entry, span: 3 } : entry
    })
  }
}

function checked (raw: unknown, defs: TileDefault[]): { layout: OverviewLayout; savedAt: number } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if ((raw as { version?: unknown }).version !== LAYOUT_VERSION) return null
  const layout = readLayout(evenTopRow(raw), defs)
  if (!layout) return null
  const at = (raw as { savedAt?: unknown }).savedAt
  return { layout, savedAt: typeof at === 'number' && Number.isFinite(at) ? at : 0 }
}

function fromBrowser (key: string, storage: Storage_, defs: TileDefault[]) {
  try {
    const text = storage.getItem(key)
    return text ? checked(JSON.parse(text), defs) : null
  } catch { return null }
}

/**
 * The layout to show: this person's copy on this printer from the printer's
 * settings, or, when the printer has none, this browser's. The printer's copy
 * wins rather than the newer `savedAt`, because the clocks of two devices can
 * disagree and a fast one would otherwise pin its layout. A copy that fails
 * the check is ignored, and with none left the default is used, so a bad save
 * can never blank the page.
 */
export function loadLayout (context: LayoutContext, serverLayouts: unknown, storage: Storage_, defs: TileDefault[]): OverviewLayout {
  const server = serverLayouts && typeof serverLayouts === 'object'
    ? checked((serverLayouts as Record<string, unknown>)[serverLayoutKey(context.accountId, context.printerId)], defs)
    : null
  if (server) {
    // A layout fetched on this device must survive its next offline open.
    try {
      storage.setItem(layoutKey(context.accountId, context.printerId, context.page), JSON.stringify({ version: LAYOUT_VERSION, savedAt: server.savedAt, ...server.layout }))
    } catch { /* storage may be unavailable */ }
    return server.layout
  }
  const local = fromBrowser(layoutKey(context.accountId, context.printerId, context.page), storage, defs)
  return local?.layout ?? defaultLayout(defs)
}

/** True when this person has a layout saved before version 2 and none since: the page shows the new default and says so. */
export function staleLayout (context: LayoutContext, serverLayouts: unknown, storage: Storage_, defs: TileDefault[]): boolean {
  const fromServer = serverLayouts && typeof serverLayouts === 'object' ? (serverLayouts as Record<string, unknown>)[serverLayoutKey(context.accountId, context.printerId)] : undefined
  if (checked(fromServer, defs) || fromBrowser(layoutKey(context.accountId, context.printerId, context.page), storage, defs)) return false
  let local: unknown
  try { const text = storage.getItem(layoutKey(context.accountId, context.printerId, context.page)); local = text ? JSON.parse(text) : undefined } catch { local = undefined }
  return [fromServer, local].some(r => !!r && typeof r === 'object' && Array.isArray((r as { tiles?: unknown }).tiles))
}

/** Keeps the layout in this browser and returns the copy to send to the printer's settings. */
export function saveLayout (context: LayoutContext, layout: OverviewLayout, storage: Storage_, now: number = Date.now()): SavedLayout {
  const record: SavedLayout = { version: LAYOUT_VERSION, savedAt: now, tiles: layout.tiles.map(t => ({ ...t })), hidden: [...layout.hidden] }
  try { storage.setItem(layoutKey(context.accountId, context.printerId, context.page), JSON.stringify(record)) } catch { /* the printer still keeps it */ }
  return record
}
