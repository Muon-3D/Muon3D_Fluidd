import { afterEach, describe, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import { SocketActions } from '@/api/socketActions'
import {
  wantsColourFrom,
  METADATA_WAIT_MS,
  PREPRINT_ITEMS,
  allState,
  emptyPreprintTicks,
  formatEstimate,
  materialMatch,
  materialWords,
  preprintFor,
  toggleAll,
  wantsFrom
} from '../preprint'

describe('preprint model', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('lists the three items in exact order with exact wording', () => {
    expect(PREPRINT_ITEMS).toEqual([
      {
        key: 'plate',
        title: 'Plate clear',
        line: 'Nothing from the last print is left on the plate.'
      },
      {
        key: 'material',
        title: 'Correct material loaded',
        line: 'Check the spool in the printer is the one this file was sliced for.'
      },
      {
        key: 'clean',
        title: 'Plate clean',
        line: 'No dust, oil or glue. Wipe it with isopropyl alcohol if you are unsure.'
      }
    ])
  })

  describe('allState', () => {
    it('returns false when none is ticked', () => {
      expect(allState(emptyPreprintTicks())).toBe(false)
    })

    it('returns mixed when one or two are ticked', () => {
      expect(allState({ plate: true, material: false, clean: false })).toBe('mixed')
      expect(allState({ plate: true, material: false, clean: true })).toBe('mixed')
      expect(allState({ plate: false, material: true, clean: true })).toBe('mixed')
    })

    it('returns true when all three are ticked', () => {
      expect(allState({ plate: true, material: true, clean: true })).toBe(true)
    })
  })

  describe('toggleAll', () => {
    it('ticks all three from false', () => {
      expect(toggleAll({ plate: false, material: false, clean: false })).toEqual({
        plate: true,
        material: true,
        clean: true
      })
    })

    it('ticks all three from mixed', () => {
      expect(toggleAll({ plate: true, material: false, clean: true })).toEqual({
        plate: true,
        material: true,
        clean: true
      })
    })

    it('unticks all three from true', () => {
      expect(toggleAll({ plate: true, material: true, clean: true })).toEqual({
        plate: false,
        material: false,
        clean: false
      })
    })
  })

  describe('wantsFrom', () => {
    it('returns the first filament_type entry split on semicolon and trimmed', () => {
      expect(wantsFrom({ filament_type: 'PETG' })).toBe('PETG')
      expect(wantsFrom({ filament_type: ' PETG ; PLA ' })).toBe('PETG')
    })

    it('returns null when missing or empty', () => {
      expect(wantsFrom(undefined)).toBeNull()
      expect(wantsFrom({})).toBeNull()
      expect(wantsFrom({ filament_type: '' })).toBeNull()
      expect(wantsFrom({ filament_type: '   ;PLA' })).toBeNull()
    })
  })

  describe('materialMatch', () => {
    it('matches ignoring case when both are known', () => {
      expect(materialMatch('PETG', { loaded: true, name: 'PETG' })).toBe('match')
      expect(materialMatch('petg', { loaded: true, name: 'PETG' })).toBe('match')
    })

    it('returns mismatch when both are known and differ', () => {
      expect(materialMatch('PETG', { loaded: true, name: 'PLA' })).toBe('mismatch')
    })

    it('returns none when nothing is loaded', () => {
      expect(materialMatch('PETG', { loaded: false, name: null })).toBe('none')
      expect(materialMatch('PETG', { loaded: false, name: 'PETG' })).toBe('none')
      expect(materialMatch(null, { loaded: false, name: null })).toBe('none')
    })

    it('returns unknown otherwise', () => {
      expect(materialMatch('PETG', { loaded: true, name: null })).toBe('unknown')
      expect(materialMatch(null, { loaded: true, name: 'PETG' })).toBe('unknown')
      expect(materialMatch(null, { loaded: true, name: null })).toBe('unknown')
    })
  })

  describe('materialWords', () => {
    it('match with named colour includes lower-case colour name', () => {
      expect(materialWords('PETG', { loaded: true, name: 'PETG', colour: '#8B8F94' })).toEqual({
        left: 'PETG · grey',
        middle: 'Matches',
        right: 'PETG · any colour',
        tone: 'success',
        question: 'Is PETG loaded?'
      })
    })

    it('match with custom colour or no colour omits colour name', () => {
      expect(materialWords('PLA', { loaded: true, name: 'PLA', colour: '#123456' })).toEqual({
        left: 'PLA',
        middle: 'Matches',
        right: 'PLA · any colour',
        tone: 'success',
        question: 'Is PLA loaded?'
      })
      expect(materialWords('PLA', { loaded: true, name: 'PLA', colour: null })).toEqual({
        left: 'PLA',
        middle: 'Matches',
        right: 'PLA · any colour',
        tone: 'success',
        question: 'Is PLA loaded?'
      })
    })

    it('mismatch gives warning tone and never blocks', () => {
      expect(materialWords('PETG', { loaded: true, name: 'PLA', colour: '#D13438' })).toEqual({
        left: 'PLA · red',
        middle: "Doesn't match",
        right: 'PETG · any colour',
        tone: 'warning',
        question: 'Is PETG loaded?'
      })
    })

    it('none gives Nothing loaded and Load it first, with or without wants', () => {
      expect(materialWords('PETG', { loaded: false, name: null, colour: null })).toEqual({
        left: 'Nothing loaded',
        middle: 'Load it first',
        right: 'PETG · any colour',
        tone: 'warning',
        question: 'Is PETG loaded?'
      })
      expect(materialWords(null, { loaded: false, name: null, colour: null })).toEqual({
        left: 'Nothing loaded',
        middle: 'Load it first',
        right: 'Not in the file',
        tone: 'warning',
        question: 'Is the right material loaded?'
      })
    })

    it('unknown gives muted Check by eye for every unknown combination', () => {
      expect(materialWords('PETG', { loaded: true, name: null, colour: null })).toEqual({
        left: 'Not set',
        middle: 'Check by eye',
        right: 'PETG · any colour',
        tone: 'muted',
        question: 'Is PETG loaded?'
      })
      expect(materialWords(null, { loaded: true, name: 'PETG', colour: null })).toEqual({
        left: 'PETG',
        middle: 'Check by eye',
        right: 'Not in the file',
        tone: 'muted',
        question: 'Is the right material loaded?'
      })
      expect(materialWords(null, { loaded: true, name: null, colour: null })).toEqual({
        left: 'Not set',
        middle: 'Check by eye',
        right: 'Not in the file',
        tone: 'muted',
        question: 'Is the right material loaded?'
      })
    })
  })

  describe('formatEstimate', () => {
    it('formats minutes and hours from 60 min', () => {
      expect(formatEstimate(null)).toBeNull()
      expect(formatEstimate(0)).toBeNull()
      expect(formatEstimate(25)).toBe('about 1 min')
      expect(formatEstimate(1800)).toBe('about 30 min')
      expect(formatEstimate(3600)).toBe('about 1 h')
      expect(formatEstimate(5400)).toBe('about 1 h 30 min')
    })
  })

  describe('preprintFor', () => {
    it('reads cached metadata and save_variables loaded filament', async () => {
      const metaSpy = vi.spyOn(SocketActions, 'serverFilesMetadata').mockResolvedValue(undefined)
      const vm = {
        $store: {
          state: {
            printer: {
              printer: {
                save_variables: {
                  variables: { muon_material: '"PETG"', muon_material_colour: '"8B8F94"' }
                }
              }
            },
            config: { uiSettings: { general: {} } }
          },
          getters: {
            'config/getDisplayName': 'muon-boxwood-367a',
            'config/getTempPresets': [],
            'files/getFile': (rootPath: string, name: string) =>
              rootPath === 'gcodes' && name === 'Spring clip v2.gcode'
                ? { filament_type: 'PETG', estimated_time: 2700 }
                : undefined
          }
        }
      } as unknown as Vue

      const result = await preprintFor(vm, 'Spring clip v2.gcode')
      expect(metaSpy).not.toHaveBeenCalled()
      expect(result).toEqual({
        printer: 'Boxwood',
        file: 'Spring clip v2.gcode',
        estimate: 'about 45 min',
        wants: 'PETG',
        wantsColour: null,
        loaded: { loaded: true, name: 'PETG', colour: '#8B8F94' }
      })
    })

    it('requests metadata and times out after 1500 ms with wants null', async () => {
      vi.useFakeTimers()
      const metaSpy = vi.spyOn(SocketActions, 'serverFilesMetadata').mockResolvedValue(undefined)
      const unsubscribe = vi.fn()
      const vm = {
        $store: {
          state: {
            printer: { printer: {} },
            config: { uiSettings: { general: { loadedMaterial: 'PLA', loadedMaterialColour: '#F07B22' } } }
          },
          getters: {
            'config/getDisplayName': 'Walnut',
            'config/getTempPresets': [],
            'files/getFile': () => undefined
          },
          subscribe: () => unsubscribe
        }
      } as unknown as Vue

      const pending = preprintFor(vm, 'part.gcode')
      expect(metaSpy).toHaveBeenCalledWith('part.gcode')
      vi.advanceTimersByTime(METADATA_WAIT_MS)
      const result = await pending
      expect(unsubscribe).toHaveBeenCalledTimes(1)
      expect(result).toEqual({
        printer: 'Walnut',
        file: 'part.gcode',
        estimate: null,
        wants: null,
        wantsColour: null,
        loaded: { loaded: true, name: 'PLA', colour: '#F07B22' }
      })
    })

    it('resolves immediately when files/setFileUpdate arrives for the file', async () => {
      let listener: ((m: { type: string, payload?: any }) => void) | null = null
      vi.spyOn(SocketActions, 'serverFilesMetadata').mockImplementation(async () => {
        listener?.({
          type: 'files/setFileUpdate',
          payload: {
            paths: { rootPath: 'gcodes', filename: 'clip.gcode' },
            file: { filament_type: 'ABS;PLA', estimated_time: 5400 }
          }
        })
      })
      const vm = {
        $store: {
          state: {
            printer: { printer: {} },
            config: { uiSettings: { general: {} } }
          },
          getters: {
            'config/getDisplayName': 'Boxwood',
            'config/getTempPresets': [],
            'files/getFile': () => undefined
          },
          subscribe: (fn: (m: { type: string, payload?: any }) => void) => {
            listener = fn
            return () => { listener = null }
          }
        }
      } as unknown as Vue

      const result = await preprintFor(vm, 'clip.gcode')
      expect(result.wants).toBe('ABS')
      expect(result.estimate).toBe('about 1 h 30 min')
      expect(result.loaded).toEqual({ loaded: false, name: null, colour: null })
    })
  })

  it('wantsColourFrom reads the first filament colour as #RRGGBB, else null', () => {
    expect(wantsColourFrom({ filament_colors: ['#e8a53b;#000000'] })).toBe('#E8A53B')
    expect(wantsColourFrom({ filament_colors: '#E8A53B' })).toBe('#E8A53B')
    expect(wantsColourFrom({ filament_colors: ['nope'] })).toBeNull()
    expect(wantsColourFrom({})).toBeNull()
    expect(wantsColourFrom(undefined)).toBeNull()
  })
})
