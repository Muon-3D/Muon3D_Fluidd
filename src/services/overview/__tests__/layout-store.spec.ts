import { describe, expect, it } from 'vitest'
import { savedLayouts, saveServerLayout } from '@/services/layout/layout-access'
import { overviewTiles } from '@/components/widgets/overview/registry'
import { defaultLayout, layoutKey, serverLayoutKey, type TileDefault } from '../layout'
import { evenTopRow, loadLayout, saveLayout } from '../layout-store'

const defs: TileDefault[] = [{ id: 'stage', span: 7, rows: 2 }, { id: 'job', span: 5 }, { id: 'bed', span: 3 }]
const ctx = { accountId: 'acc-1', printerId: 'boxwood' }

function memory (initial: Record<string, string> = {}) {
  const data = { ...initial }
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v } }
}
const mine = { tiles: [{ id: 'bed', span: 6, rows: 1 }], hidden: ['stage', 'job'] }

describe('saving and loading the Overview layout', () => {
  it('shows the default when nothing is saved', () => {
    expect(loadLayout(ctx, undefined, memory(), defs)).toEqual(defaultLayout(defs))
  })

  it('keeps it in the browser per person and per printer', () => {
    const storage = memory()
    saveLayout(ctx, mine, storage, 5)
    expect(Object.keys(storage.data)).toEqual([layoutKey('acc-1', 'boxwood')])
    expect(loadLayout(ctx, undefined, storage, defs)).toEqual(mine)
    expect(loadLayout({ accountId: 'acc-2', printerId: 'boxwood' }, undefined, storage, defs)).toEqual(defaultLayout(defs))
    expect(loadLayout({ accountId: 'acc-1', printerId: 'walnut' }, undefined, storage, defs)).toEqual(defaultLayout(defs))
  })

  it('shares one Moonraker key across routes, isolated by page and account', () => {
    const layouts: Record<string, unknown> = {}
    const store = {
      state: { config: { uiSettings: { overview: { layouts } } } },
      dispatch: (type: string, payload?: unknown) => {
        const { path, value, server } = payload as { path: string, value: unknown, server: boolean }
        expect(type).toBe('config/saveByPath')
        expect(server).toBe(true)
        expect(path.split('.')).toHaveLength(4)
        layouts[path.split('.')[3]] = value
      }
    }
    const account = { ...ctx, accountId: 'a.b' }
    const changed = { ...account, printerId: 'new-address' }
    saveServerLayout(store, 'overview', account, saveLayout(account, mine, memory()))
    const retrieve = (c: typeof ctx) => loadLayout(c, savedLayouts(store, 'overview', c), memory(), defs)
    expect(retrieve(changed)).toEqual(mine)
    expect(retrieve({ ...changed, accountId: 'a_b' })).toEqual(defaultLayout(defs))
    expect(savedLayouts(store, 'control', account)).toBeUndefined()
  })

  it('returns the copy to send to the printer settings', () => {
    const record = saveLayout(ctx, mine, memory(), 123)
    expect(record).toEqual({ version: 2, savedAt: 123, ...mine })
  })

  it('follows the person to another browser through the printer settings', () => {
    const saved = saveLayout(ctx, mine, memory(), 5)
    const fresh = memory()
    expect(loadLayout(ctx, { [serverLayoutKey('acc-1', 'boxwood')]: saved }, fresh, defs)).toEqual(mine)
    expect(loadLayout({ accountId: 'acc-2', printerId: 'boxwood' }, { [serverLayoutKey('acc-1', 'boxwood')]: saved }, fresh, defs)).toEqual(defaultLayout(defs))
  })

  it("uses the printer's copy over this browser's, whatever the clocks say", () => {
    // A device with a fast clock must not pin its layout over a later save elsewhere.
    const storage = memory()
    saveLayout(ctx, mine, storage, 9_999_999_999_999)
    const server = saveLayout(ctx, defaultLayout(defs), memory(), 1)
    expect(loadLayout(ctx, { [serverLayoutKey('acc-1', 'boxwood')]: server }, storage, defs)).toEqual(defaultLayout(defs))
    // Offline now uses the last good server copy.
    expect(loadLayout(ctx, {}, storage, defs)).toEqual(defaultLayout(defs))
  })

  it('ignores a bad copy and uses the other one, or the default', () => {
    const good = saveLayout(ctx, mine, memory(), 5)
    const key = layoutKey('acc-1', 'boxwood')
    expect(loadLayout(ctx, { [serverLayoutKey('acc-1', 'boxwood')]: good }, memory({ [key]: '{not json' }), defs)).toEqual(mine)
    expect(loadLayout(ctx, { [serverLayoutKey('acc-1', 'boxwood')]: { tiles: 4 } }, memory({ [key]: JSON.stringify({ tiles: [{ id: 'ghost' }] }) }), defs)).toEqual(defaultLayout(defs))
    expect(loadLayout(ctx, 'junk', memory({ [key]: 'null' }), defs)).toEqual(defaultLayout(defs))
  })

  it('cleans a saved copy that names tiles it should not', () => {
    const storage = memory({ [layoutKey('acc-1', 'boxwood')]: JSON.stringify({ version: 2, savedAt: 1, tiles: [{ id: 'ghost', span: 4 }, { id: 'job', span: 40, rows: 9 }], hidden: [] }) })
    expect(loadLayout(ctx, undefined, storage, defs)).toEqual({ tiles: [{ id: 'job', span: 12, rows: 4 }], hidden: ['stage', 'bed'] })
  })

  it('survives a browser that will not store or read', () => {
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') } }
    expect(() => saveLayout(ctx, mine, broken, 1)).not.toThrow()
    expect(loadLayout(ctx, undefined, broken, defs)).toEqual(defaultLayout(defs))
  })
})

describe('the top row saved before it was even (KAN-9068)', () => {
  const key = layoutKey('acc-1', 'boxwood')
  const uneven = {
    version: 2,
    savedAt: 1,
    tiles: [
      { id: 'stage', span: 7, rows: 2 },
      { id: 'hotend', span: 2, rows: 1 },
      { id: 'bed', span: 2, rows: 1 },
      { id: 'position', span: 3, rows: 1 },
      { id: 'mode', span: 5, rows: 1 }
    ],
    hidden: []
  }
  const spanOf = (layout: { tiles: Array<{ id: string; span: number }> }, id: string) => layout.tiles.find(t => t.id === id)?.span

  it('evens the untouched 2/2/3/5 row to 3/3/3/3 when loaded through loadLayout (before snapSize)', () => {
    const fromBrowser = loadLayout(ctx, undefined, memory({ [key]: JSON.stringify(uneven) }), overviewTiles)
    expect(['hotend', 'bed', 'position', 'mode'].map(id => spanOf(fromBrowser, id))).toEqual([3, 3, 3, 3])
    expect(spanOf(fromBrowser, 'stage')).toBe(7)

    const fromServer = loadLayout(ctx, { [serverLayoutKey('acc-1', 'boxwood')]: uneven }, memory(), overviewTiles)
    expect(['hotend', 'bed', 'position', 'mode'].map(id => spanOf(fromServer, id))).toEqual([3, 3, 3, 3])
  })

  it('leaves a row someone resized to a real size (mode M = 6 or position M = 4) alone', () => {
    const wideMode = { ...uneven, tiles: uneven.tiles.map(t => t.id === 'mode' ? { ...t, span: 6 } : t) }
    const loadedMode = loadLayout(ctx, undefined, memory({ [key]: JSON.stringify(wideMode) }), overviewTiles)
    expect(spanOf(loadedMode, 'mode')).toBe(6)

    const widePos = { ...uneven, tiles: uneven.tiles.map(t => t.id === 'position' ? { ...t, span: 4 } : t) }
    const loadedPos = loadLayout(ctx, undefined, memory({ [key]: JSON.stringify(widePos) }), overviewTiles)
    expect(spanOf(loadedPos, 'position')).toBe(4)
    expect(spanOf(loadedPos, 'mode')).toBe(6)
  })

  it('leaves a row with a missing tile alone', () => {
    const fewer = { ...uneven, tiles: uneven.tiles.filter(t => t.id !== 'bed'), hidden: ['bed'] }
    const loaded = loadLayout(ctx, undefined, memory({ [key]: JSON.stringify(fewer) }), overviewTiles)
    expect(loaded.hidden).toContain('bed')
    expect(spanOf(loaded, 'mode')).toBe(6)
  })

  it('handles non-objects, prototype keys and duplicate ids safely', () => {
    expect(evenTopRow(null)).toBeNull()
    expect(evenTopRow(['not-an-object'])).toEqual(['not-an-object'])
    const withJunk = {
      ...uneven,
      tiles: [null, 42, { id: 'toString', span: 2, rows: 1 }, { id: '__proto__', span: 2, rows: 1 }, ...uneven.tiles]
    }
    const loaded = loadLayout(ctx, undefined, memory({ [key]: JSON.stringify(withJunk) }), overviewTiles)
    expect(['hotend', 'bed', 'position', 'mode'].map(id => spanOf(loaded, id))).toEqual([3, 3, 3, 3])

    const duplicate = { ...uneven, tiles: [...uneven.tiles, { id: 'hotend', span: 2, rows: 1 }] }
    expect(evenTopRow(duplicate)).toBe(duplicate)
  })
})
