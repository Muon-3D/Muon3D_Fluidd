import type { View } from './stage'

export const liteViews = {
  find: 'find',
  found: 'find',
  none: 'find',
  name: 'find',
  dark: 'find',
  search: 'search',
  many: 'search',
  knob: 'knob',
  hot: 'knob',
  pass: 'knob',
  join: 'join',
  wifi: 'join',
  region: 'join',
  joined: 'join',
  account: 'join',
  code: 'code',
  ready: 'ready'
} as const satisfies Record<View, View>
