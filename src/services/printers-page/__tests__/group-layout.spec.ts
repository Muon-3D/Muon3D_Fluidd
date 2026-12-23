import { describe, expect, it } from 'vitest'
import { layoutGroups } from '../group-layout'

function layout (counts: number[], columns = 4) {
  return layoutGroups(counts.map((count, i) => ({ id: String(i), count })), columns)
}

describe('printer group rows', () => {
  it('gives one printer in one group the full row', () => {
    expect(layout([1])).toEqual([[{ id: '0', width: 1 }]])
  })

  it('splits two individual printers equally, even with three columns', () => {
    expect(layout([1, 1], 3)).toEqual([[{ id: '0', width: 0.5 }, { id: '1', width: 0.5 }]])
  })

  it('keeps two printers in one full-width group for left-aligned card placement', () => {
    expect(layout([2])).toEqual([[{ id: '0', width: 1 }]])
  })

  it('starts a new row when two groups would overrun', () => {
    expect(layout([3, 2])).toEqual([[{ id: '0', width: 1 }], [{ id: '1', width: 1 }]])
  })

  it('puts a later group in the first row with room for it', () => {
    expect(layout([3, 2, 1])).toEqual([
      [{ id: '0', width: 0.75 }, { id: '2', width: 0.25 }],
      [{ id: '1', width: 1 }]
    ])
  })

  it('fits three groups in proportion to their counts', () => {
    expect(layout([1, 2, 1])).toEqual([[{ id: '0', width: 0.25 }, { id: '1', width: 0.5 }, { id: '2', width: 0.25 }]])
  })

  it('preserves whole card columns in a mixed row with spare space', () => {
    expect(layout([2, 1, 1], 5)).toEqual([[{ id: '0', width: 0.4 }, { id: '1', width: 0.2 }, { id: '2', width: 0.4 }]])
  })

  it('keeps an oversized group together on its own row', () => {
    expect(layout([2, 8, 2])).toEqual([
      [{ id: '0', width: 0.5 }, { id: '2', width: 0.5 }],
      [{ id: '1', width: 1 }]
    ])
  })

  it('reserves space for visible empty groups and produces no rows for no groups', () => {
    expect(layout([0, 0])).toEqual([[{ id: '0', width: 0.5 }, { id: '1', width: 0.5 }]])
    expect(layout([])).toEqual([])
  })

  it('falls back to one column before the grid is measured', () => {
    expect(layout([1, 1], 0)).toHaveLength(2)
  })

  it('never puts a placeholder before a printer, even where an earlier row has room', () => {
    const rows = layoutGroups([{ id: 'a', count: 2 }, { id: 'b', count: 4 }, { id: 'hint', count: 1, last: true }], 4)
    expect(rows.map(row => row.map(g => g.id))).toEqual([['a'], ['b'], ['hint']])
  })

  it('puts a placeholder next to a lone printer, not across the row from it', () => {
    expect(layout([1], 5)).toEqual([[{ id: '0', width: 1 }]])
    expect(layoutGroups([{ id: 'a', count: 1 }, { id: 'hint', count: 1, last: true }], 5))
      .toEqual([[{ id: 'a', width: 0.2 }, { id: 'hint', width: 0.8 }]])
  })
})
