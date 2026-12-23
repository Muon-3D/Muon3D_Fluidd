interface GroupSize {
  id: string
  count: number
}

export interface GroupPlacement {
  id: string
  /** Fraction of the row, including the group's share of the gutter. */
  width: number
}

/** First fit (Jack, 21 December): a section goes in the first row with room for it, so a small one fills the space an
 * earlier row has left. The page draws the sections in the rows' order, so Tab goes the way the eye does.
 * Empty editable groups still need a drop target.
 * Oversized groups get their own row and wrap cards inside it. */
export function layoutGroups (groups: readonly GroupSize[], columns: number): GroupPlacement[][] {
  const capacity = Math.max(1, Math.floor(columns))
  const rows: Array<{ used: number, groups: GroupSize[] }> = []
  for (const { id, count } of groups) {
    const slots = Math.min(capacity, Math.max(1, count))
    let row = rows.find(r => r.used + slots <= capacity)
    if (!row) {
      row = { used: 0, groups: [] }
      rows.push(row)
    }
    row.groups.push({ id, count: slots })
    row.used += slots
  }
  // Keep card columns aligned across mixed rows. Spare columns belong to
  // the last section, except for a pair of singletons which split evenly.
  return rows.map(({ groups, used }) => groups.map(({ id, count }, index) => {
    if (groups.length === 2 && used === 2) return { id, width: 0.5 }
    const spare = index === groups.length - 1 ? capacity - used : 0
    return { id, width: (count + spare) / capacity }
  }))
}
