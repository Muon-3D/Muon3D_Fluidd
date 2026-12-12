import { describe, expect, it } from 'vitest'
import formatAsFile from '../format-as-file'

describe('formatAsFile extension', () => {
  it('is empty for a dotless file-change path', () => {
    const file = formatAsFile('gcodes', { root: 'gcodes', path: 'README', modified: 0, size: 0 })
    expect(file.extension).toBe('')
  })

  it('is empty for a dotless printer filename inside a dotted folder', () => {
    const file = formatAsFile('gcodes', { filename: 'folder.v2/gcode', modified: 0, size: 0 })
    expect(file.extension).toBe('')
  })

  it('preserves the suffix after the last dot', () => {
    const file = formatAsFile('gcodes', { filename: 'folder.v2/part.v3.GCODE', modified: 0, size: 0 })
    expect(file.extension).toBe('GCODE')
  })
})
