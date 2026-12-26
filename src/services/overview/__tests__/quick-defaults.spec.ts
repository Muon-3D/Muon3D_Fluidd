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

describe('defaultQuick', () => {
  it('always offers Home all, even when the printer has no macros at all', () => {
    const chosen = defaultQuick(new Set())
    expect(chosen.map(c => c.id)).toEqual(['home'])
    expect(chosen[0]).toMatchObject({ found: '', gcode: 'G28', names: [] })
  })

  it('offers the defaults the printer has, in priority order, whatever order the set lists them', () => {
    const have = new Set(['Z_PARK', 'PURGE_LINE', 'LOAD_FILAMENT', 'UNLOAD_FILAMENT', 'LED_MODE', 'BED_MESH_CALIBRATE'])
    const chosen = defaultQuick(have)
    expect(chosen.map(c => [c.id, c.found])).toEqual([
      ['home', ''],
      ['load', 'LOAD_FILAMENT'],
      ['unload', 'UNLOAD_FILAMENT'],
      ['purge', 'PURGE_LINE'],
      ['lights-off', 'LED_MODE'],
      ['mesh', 'BED_MESH_CALIBRATE'],
      ['zpark', 'Z_PARK']
    ])
  })

  it('never invents a dead button for a macro the printer does not have', () => {
    const ids = defaultQuick(new Set(['LOAD_FILAMENT'])).map(c => c.id)
    expect(ids).toEqual(['home', 'load'])
    expect(ids).not.toContain('purge')
    expect(ids).not.toContain('clean')
  })

  it('matches upper-case names only, as the tile feeds it', () => {
    expect(defaultQuick(new Set(['load_filament', 'Load_Filament'])).map(c => c.id)).toEqual(['home'])
  })

  it('does not mutate the defaults or share its result objects with them', () => {
    const chosen = defaultQuick(new Set(['LOAD_FILAMENT']))
    chosen[1].title = 'Changed in the test'
    expect(QUICK_DEFAULTS.find(d => d.id === 'load')?.title).toBe('Load filament')
    expect(defaultQuick(new Set(['LOAD_FILAMENT']))[1].title).toBe('Load filament')
  })

  it('lights off can still be sent as typed G-code when LED_MODE is not a macro', () => {
    const lights = QUICK_DEFAULTS.find(d => d.id === 'lights-off')
    expect(lights).toMatchObject({ names: ['LED_MODE'], gcode: 'LED_MODE MODE=off' })
    expect(defaultQuick(new Set()).map(c => c.id)).not.toContain('lights-off')
  })

  it('leaves the test and dev macros out of the defaults on purpose', () => {
    const defaultNames = QUICK_DEFAULTS.flatMap(d => d.names)
    for (const leftOut of QUICK_LEFT_OUT) expect(defaultNames).not.toContain(leftOut)
    expect(QUICK_LEFT_OUT).toContain('TEST_SPEED')
    expect(QUICK_LEFT_OUT.length).toBeGreaterThan(0)
  })
})

describe('the busy and move sets', () => {
  it('blocks the head-moving defaults while a print runs', () => {
    for (const id of QUICK_MOVE_IDS) {
      expect(QUICK_BUSY_BLOCKED.has(id), id).toBe(true)
      expect(QUICK_DEFAULTS.map(d => d.id)).toContain(id)
    }
    expect([...QUICK_MOVE_IDS].sort()).toEqual(['center', 'home', 'park', 'zpark'])
  })

  it('keeps filament load/unload/cut and lights off available while busy', () => {
    for (const id of ['load', 'unload', 'cut', 'lights-off']) {
      expect(QUICK_BUSY_BLOCKED.has(id), id).toBe(false)
    }
  })

  it('blocks calibrations and purges while busy', () => {
    for (const id of ['purge', 'clean', 'mesh', 'pid-hotend', 'pid-bed', 'probe']) {
      expect(QUICK_BUSY_BLOCKED.has(id), id).toBe(true)
    }
    for (const id of QUICK_BUSY_BLOCKED) expect(QUICK_DEFAULTS.map(d => d.id)).toContain(id)
  })
})

describe('quickSlots', () => {
  it('uses the tile size and gap it lays out with', () => {
    expect(TILE_MIN).toBe(128)
    expect(TILE_GAP).toBe(10)
  })

  it.each([
    [0, 10, { perRow: 2, shown: 3 }],
    [128, 10, { perRow: 2, shown: 3 }],
    [266, 10, { perRow: 2, shown: 3 }],
    [404, 10, { perRow: 3, shown: 5 }],
    [542, 10, { perRow: 4, shown: 7 }],
    [680, 10, { perRow: 5, shown: 9 }],
    [404, 2, { perRow: 2, shown: 2 }],
    [404, 1, { perRow: 2, shown: 1 }],
    [404, 0, { perRow: 2, shown: 0 }],
    [10000, 0, { perRow: 2, shown: 0 }]
  ] as const)('width %d with %d available fits %j', (width, available, slots) => {
    expect(quickSlots(width, available)).toEqual(slots)
  })

  it('never shows more than are available or fits two rows minus the All commands tile', () => {
    for (const width of [0, 127, 128, 200, 404, 1000]) {
      for (const available of [0, 1, 3, 9, 100]) {
        const { perRow, shown } = quickSlots(width, available)
        expect(shown).toBeLessThanOrEqual(available)
        expect(perRow).toBeGreaterThanOrEqual(2)
        expect(shown).toBeLessThanOrEqual(2 * perRow - 1)
      }
    }
  })

  it('shows nothing for a negative availability rather than a negative count', () => {
    expect(quickSlots(404, -3)).toEqual({ perRow: 2, shown: 0 })
  })
})
