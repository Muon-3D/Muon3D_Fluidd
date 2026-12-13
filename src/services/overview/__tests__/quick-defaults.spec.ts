import { describe, expect, it } from 'vitest'
import {
  QUICK_BUSY_BLOCKED,
  QUICK_DEFAULTS,
  QUICK_LEFT_OUT,
  QUICK_MOVE_IDS,
  TILE_GAP,
  TILE_MIN,
  defaultQuick,
  quickSlots
} from '../quick-defaults'

describe('QUICK_DEFAULTS', () => {
  it('lists the defaults in priority order, ids unique', () => {
    const ids = QUICK_DEFAULTS.map(d => d.id)
    expect(ids).toEqual([
      'home', 'load', 'unload', 'purge', 'clean', 'cut', 'park', 'center',
      'lights-off', 'mesh', 'pid-hotend', 'pid-bed', 'probe', 'zpark'
    ])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('carries gcode only for the entries sent as typed G-code', () => {
    const withGcode = QUICK_DEFAULTS.filter(d => d.gcode).map(d => [d.id, d.gcode])
    expect(withGcode).toEqual([
      ['home', 'G28'],
      ['lights-off', 'LED_MODE MODE=off']
    ])
    expect(QUICK_DEFAULTS.find(d => d.id === 'home')?.names).toEqual([])
  })

  it('leaves the test and dev macros out on purpose', () => {
    const names = QUICK_DEFAULTS.flatMap(d => d.names)
    for (const leftOut of QUICK_LEFT_OUT) {
      expect(names).not.toContain(leftOut)
    }
    expect(defaultQuick(new Set(QUICK_LEFT_OUT)).map(d => d.id)).toEqual(['home'])
  })
})

describe('defaultQuick', () => {
  it('keeps only what the printer has, in priority order, naming what matched', () => {
    const chosen = defaultQuick(new Set(['CLEAN_NOZZLE', 'LOAD_FILAMENT', 'LED_MODE']))

    expect(chosen.map(d => [d.id, d.found])).toEqual([
      ['home', ''],
      ['load', 'LOAD_FILAMENT'],
      ['clean', 'CLEAN_NOZZLE'],
      ['lights-off', 'LED_MODE']
    ])
  })

  it('always offers the entry with no names, and nothing else when the printer has none', () => {
    const chosen = defaultQuick(new Set())
    expect(chosen.map(d => [d.id, d.found])).toEqual([['home', '']])
  })

  it('matches upper-case names as documented, so lower case does not match', () => {
    expect(defaultQuick(new Set(['load_filament'])).map(d => d.id)).toEqual(['home'])
  })

  it('returns copies, not the shared defaults', () => {
    const chosen = defaultQuick(new Set(['LOAD_FILAMENT']))
    const load = chosen.find(d => d.id === 'load')
    expect(load).not.toBe(QUICK_DEFAULTS.find(d => d.id === 'load'))
    expect(load).toMatchObject({ title: 'Load filament', icon: 'spool', names: ['LOAD_FILAMENT'] })
  })

  it('offers every default when the printer has every name', () => {
    const have = new Set(QUICK_DEFAULTS.flatMap(d => d.names))
    expect(defaultQuick(have).map(d => d.id)).toEqual(QUICK_DEFAULTS.map(d => d.id))
  })
})

describe('busy and move sets', () => {
  it('blocks the head-moving and calibrating defaults while busy, but not filament or lights', () => {
    for (const id of ['load', 'unload', 'cut', 'lights-off']) {
      expect(QUICK_BUSY_BLOCKED.has(id)).toBe(false)
    }
    for (const id of ['home', 'purge', 'clean', 'park', 'center', 'mesh', 'pid-hotend', 'pid-bed', 'probe', 'zpark']) {
      expect(QUICK_BUSY_BLOCKED.has(id)).toBe(true)
    }
  })

  it('offers no plain moves while busy, and every id it names is a real default', () => {
    const ids = new Set(QUICK_DEFAULTS.map(d => d.id))
    for (const id of QUICK_MOVE_IDS) {
      expect(QUICK_BUSY_BLOCKED.has(id)).toBe(true)
      expect(ids.has(id)).toBe(true)
    }
    for (const id of QUICK_BUSY_BLOCKED) {
      expect(ids.has(id)).toBe(true)
    }
  })
})

describe('quickSlots', () => {
  it('uses the tile size and gap it lays out with', () => {
    expect(TILE_MIN).toBe(128)
    expect(TILE_GAP).toBe(10)
  })

  it.each([
    // [width, available, perRow, shown]
    [0, 0, 2, 0],
    [0, 1, 2, 1],
    [0, 2, 2, 2],
    [0, 3, 2, 3],
    [0, 10, 2, 3],
    [128, 10, 2, 3],
    [266, 10, 2, 3],
    [404, 10, 3, 5],
    [404, 4, 3, 4],
    [404, 5, 3, 5],
    [1000, 4, 3, 4],
    [1000, 14, 7, 13],
    [1000, 13, 7, 13],
    [1000, 12, 7, 12],
    [-100, 5, 2, 3],
    [404, -1, 2, 0]
  ])('width %d with %d available fits %d per row, showing %d', (width, available, perRow, shown) => {
    expect(quickSlots(width, available)).toEqual({ perRow, shown })
  })

  it('never shows entries past the two rows, leaving the last tile for All commands', () => {
    for (const width of [0, 128, 266, 404, 700, 1000, 2000]) {
      const fit = Math.max(2, Math.floor((width + TILE_GAP) / (TILE_MIN + TILE_GAP)))
      expect(quickSlots(width, 100).shown).toBe(2 * fit - 1)
    }
  })
})
