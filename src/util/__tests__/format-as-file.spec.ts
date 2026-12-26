import { describe, expect, it } from 'vitest'
import formatAsFile from '../format-as-file'

describe('format-as-file', () => {
  it('formats a file-change item at the root', () => {
    expect(formatAsFile('gcodes', { root: 'gcodes', path: 'benchy.gcode', modified: 1700000000000, size: 12345 })).toEqual({
      type: 'file',
      filename: 'benchy.gcode',
      extension: 'gcode',
      name: 'benchy.gcode',
      path: '',
      size: 12345,
      modified: 1700000000000
    })
  })

  it('keeps the folder below the root as the path of a file-change item', () => {
    const out = formatAsFile('gcodes', { root: 'gcodes', path: 'subdir/deep/model.stl', modified: 42, size: 7 })
    expect(out).toMatchObject({
      filename: 'model.stl',
      extension: 'stl',
      name: 'model.stl',
      path: 'subdir/deep',
      size: 7,
      modified: 42
    })
    // Only the formatted fields: the change item's own root does not ride along.
    expect(out).not.toHaveProperty('root')
  })

  it('takes the extension after the last dot, as it stands', () => {
    expect(formatAsFile('gcodes', { root: 'gcodes', path: 'archive.tar.gz', modified: 0, size: 0 }).extension).toBe('gz')
    expect(formatAsFile('gcodes', { root: 'gcodes', path: 'MODEL.GCODE', modified: 0, size: 0 }).extension).toBe('GCODE')
    expect(formatAsFile('gcodes', { root: 'gcodes', path: 'trailing.', modified: 0, size: 0 }).extension).toBe('')
  })

  it('formats a printer file, keeping its size and other fields', () => {
    const out = formatAsFile('gcodes', {
      filename: 'subdir/benchy.gcode',
      modified: '2024-01-02T03:04:05.000Z',
      size: 999,
      permissions: 'rw'
    })
    expect(out).toEqual({
      type: 'file',
      filename: 'benchy.gcode',
      extension: 'gcode',
      name: 'benchy.gcode',
      path: 'subdir',
      size: 999,
      permissions: 'rw',
      modified: Date.parse('2024-01-02T03:04:05.000Z')
    })
  })

  it('converts a printer file modified time to epoch milliseconds', () => {
    const asMs = formatAsFile('gcodes', { filename: 'a.gcode', modified: 1700000000000, size: 1 })
    expect(asMs.modified).toBe(1700000000000)
    const atRoot = formatAsFile('config', { filename: 'printer.cfg', modified: '2024-06-01T00:00:00.000Z', size: 2 })
    expect(atRoot).toMatchObject({ filename: 'printer.cfg', path: '', extension: 'cfg', modified: Date.parse('2024-06-01T00:00:00.000Z') })
  })

  it('keeps metadata fields of a printer file with metadata', () => {
    const out = formatAsFile('gcodes', {
      filename: 'b.gcode',
      modified: '2024-01-02T03:04:05.000Z',
      size: 5,
      estimated_time: 61.5,
      filament_type: 'PLA'
    } as never)
    expect(out).toMatchObject({ estimated_time: 61.5, filament_type: 'PLA', filename: 'b.gcode', extension: 'gcode' })
  })

  it('reads a file by its path when it carries both path and filename', () => {
    const out = formatAsFile('gcodes', {
      root: 'gcodes',
      path: 'from/path.gcode',
      filename: 'elsewhere/other.gcode',
      modified: 3,
      size: 4
    } as never)
    expect(out).toMatchObject({ filename: 'path.gcode', path: 'from', size: 4, modified: 3 })
  })

  it('does not treat a printer file as a change item just for having a path-like filename', () => {
    const out = formatAsFile('gcodes', { filename: 'a/path/name.gcode', modified: '2024-01-02T03:04:05.000Z', size: 8 })
    expect(out).toMatchObject({ filename: 'name.gcode', path: 'a/path', size: 8 })
  })
})
