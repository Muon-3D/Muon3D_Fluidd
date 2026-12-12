import { describe, expect, it, vi } from 'vitest'
import { arcMoveToSvgPath, binarySearch, moveToSVGPath } from '../gcode-preview'
import type { ArcMove, Move, Point } from '@/store/gcodePreview/types'

const sorted = [10, 20, 30, 40, 50]
// The comparer's sign convention, as the one caller uses it: target minus item.
const forTarget = (target: number) => (item: number) => target - item

describe('binarySearch', () => {
  it('finds a value in the middle, at the start and at the end', () => {
    expect(binarySearch(sorted, forTarget(30))).toBe(2)
    expect(binarySearch(sorted, forTarget(10))).toBe(0)
    expect(binarySearch(sorted, forTarget(50))).toBe(4)
    expect(binarySearch(sorted, forTarget(20))).toBe(1)
    expect(binarySearch(sorted, forTarget(40))).toBe(3)
  })

  it('returns -1 when the value is not there', () => {
    expect(binarySearch(sorted, forTarget(35))).toBe(-1)
    expect(binarySearch(sorted, forTarget(5))).toBe(-1)
    expect(binarySearch(sorted, forTarget(60))).toBe(-1)
    expect(binarySearch([10, 20], forTarget(15))).toBe(-1)
  })

  it('with approx, returns the last item at or before the target', () => {
    expect(binarySearch(sorted, forTarget(30), true)).toBe(2)
    expect(binarySearch(sorted, forTarget(35), true)).toBe(2)
    expect(binarySearch(sorted, forTarget(39), true)).toBe(2)
    expect(binarySearch(sorted, forTarget(60), true)).toBe(4)
    expect(binarySearch(sorted, forTarget(5), true)).toBe(-1)
    expect(binarySearch([10, 20], forTarget(15), true)).toBe(0)
  })

  it('passes the item, its index and the array to the comparer', () => {
    const comp = vi.fn((item: number) => 30 - item)
    expect(binarySearch(sorted, comp)).toBe(2)
    expect(comp).toHaveBeenCalled()
    for (const [item, index, array] of comp.mock.calls) {
      expect(array).toBe(sorted)
      expect(item).toBe(sorted[index])
    }
  })

  it('finds the only value of a pair and of a single found item', () => {
    expect(binarySearch([10, 20], forTarget(10))).toBe(0)
    expect(binarySearch([10, 20], forTarget(20))).toBe(1)
    expect(binarySearch([10], forTarget(10))).toBe(0)
    expect(binarySearch([10], forTarget(10), true)).toBe(0)
  })
})

describe('moveToSVGPath', () => {
  const toolhead: Point = { x: 5, y: 7 }

  it('draws a line to the destination', () => {
    const move: Move = { x: 15, y: 27, filePosition: 0 }
    expect(moveToSVGPath(toolhead, move)).toBe('L15,27')
  })

  it('keeps the toolhead on an axis the move does not give', () => {
    expect(moveToSVGPath(toolhead, { x: 15, filePosition: 0 })).toBe('L15,7')
    expect(moveToSVGPath(toolhead, { y: 27, filePosition: 0 })).toBe('L5,27')
    expect(moveToSVGPath(toolhead, { filePosition: 0 })).toBe('L5,7')
  })

  it('keeps a destination of zero rather than the toolhead', () => {
    expect(moveToSVGPath(toolhead, { x: 0, y: 0, filePosition: 0 })).toBe('L0,0')
  })
})

describe('arcMoveToSvgPath', () => {
  const toolhead: Point = { x: 0, y: 0 }

  it('draws a clockwise arc about its centre', () => {
    const move = { x: 10, y: 0, i: 5, j: 0, direction: 'clockwise', filePosition: 0 } as ArcMove
    expect(arcMoveToSvgPath(toolhead, move)).toBe('A5,5,0,0,0,10,0')
  })

  it('draws a counter-clockwise arc back to the toolhead and on to the destination', () => {
    const move = { x: 10, y: 0, i: 5, j: 0, direction: 'counter-clockwise', filePosition: 0 } as ArcMove
    expect(arcMoveToSvgPath(toolhead, move)).toBe('M10,0A5,5,0,1,0,0,0M10,0')
  })

  it('uses the toolhead axis the move omits, for both centre and destination', () => {
    const cw = { i: 5, direction: 'clockwise', filePosition: 0 } as ArcMove
    expect(arcMoveToSvgPath(toolhead, cw)).toBe('A5,5,0,0,0,0,0')
    const ccwJOnly = { j: 5, direction: 'counter-clockwise', filePosition: 0 } as ArcMove
    expect(arcMoveToSvgPath(toolhead, ccwJOnly)).toBe('M0,0A5,5,0,0,0,0,0M0,0')
  })

  it('measures the radius from the toolhead to the centre', () => {
    const move = { x: 0, y: 10, i: -3, j: 4, direction: 'clockwise', filePosition: 0 } as ArcMove
    const path = arcMoveToSvgPath({ x: 3, y: 0 }, move)
    expect(path).toMatch(/^A5,5,0,\d,0,0,10$/)
  })

  it('reaches an arc through moveToSVGPath when the move carries a direction', () => {
    const move = { x: 10, y: 0, i: 5, j: 0, direction: 'clockwise', filePosition: 0 } as ArcMove
    expect(moveToSVGPath(toolhead, move)).toBe('A5,5,0,0,0,10,0')
  })

  it('refuses an arc given by radius, naming the missing sample gcode', () => {
    const move = { x: 10, y: 0, r: 5, direction: 'clockwise', filePosition: 0 } as ArcMove
    expect(() => arcMoveToSvgPath(toolhead, move)).toThrowError(
      'Arcs with the R parameter are currently not supported. Please make a Github issue with some sample gcode so we can resolve this')
    expect(() => moveToSVGPath(toolhead, move)).toThrowError(/R parameter/)
  })

  it('refuses a move with a direction but no centre or radius', () => {
    const move = { x: 10, y: 0, direction: 'clockwise', filePosition: 0 } as ArcMove
    expect(() => arcMoveToSvgPath(toolhead, move)).toThrowError(new TypeError('Move is not a valid arc'))
  })

  it('refuses an arc whose direction is neither way', () => {
    const move = { x: 10, y: 0, i: 5, j: 0, direction: 'sideways', filePosition: 0 } as unknown as ArcMove
    expect(() => arcMoveToSvgPath(toolhead, move)).toThrowError(new TypeError('move has no direction'))
  })
})
