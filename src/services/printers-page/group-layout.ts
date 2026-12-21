interface GroupSize {
  id: string
  count: number
}

export interface GroupPlacement {
  id: string
  /** Fraction of the row, including the group's share of the gutter. */
  width: number
}

/** First fit in display order. Empty editable groups still need a drop target.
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
  // Expand the sections to use the row. The card grid itself stays left aligned.
  return rows.map(row => row.groups.map(({ id, count }) => ({ id, width: count / row.used })))
}
