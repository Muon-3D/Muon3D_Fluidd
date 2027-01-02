/**
 * How Jobs orders its files: by a column of the list (name, material, time,
 * size, last printed), the newest first (the default: recent jobs), or by a
 * fact that has no column. `longest` is the Time column.
 */
export type JobsSort = 'newest' | 'name' | 'material' | 'longest' | 'size' | 'printed' | 'filament' | 'layer' | 'modified'

export const SORT_KEYS: JobsSort[] = ['newest', 'name', 'material', 'longest', 'size', 'printed', 'filament', 'layer', 'modified']

/** The orders with no column, in the header's ... menu. */
export const MORE_SORTS: Array<{ value: JobsSort, label: string }> = [
  { value: 'newest', label: 'Recent first' },
  { value: 'filament', label: 'Filament' },
  { value: 'layer', label: 'Layer height' }
]
