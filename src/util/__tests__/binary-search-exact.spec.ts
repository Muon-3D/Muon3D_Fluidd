import { describe, expect, it } from 'vitest'
import { binarySearch } from '../gcode-preview'

describe('binarySearch on a single item', () => {
  it('returns -1 in exact mode when the item does not match', () => {
    expect(binarySearch([10], item => 99 - item)).toBe(-1)
    expect(binarySearch([10], item => 5 - item)).toBe(-1)
  })

  it('returns 0 for an exact match and keeps the approximate fallback', () => {
    expect(binarySearch([10], item => 10 - item)).toBe(0)
    expect(binarySearch([10], item => 5 - item, true)).toBe(0)
  })
})

describe('binarySearch on an empty array', () => {
  it('returns -1 in exact mode and keeps the approximate fallback', () => {
    expect(binarySearch([], () => 0)).toBe(-1)
    expect(binarySearch([], () => 0, true)).toBe(0)
  })
})
