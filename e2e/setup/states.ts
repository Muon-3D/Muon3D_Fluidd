import type { Arrow, Display, View } from '@/components/muon-setup/stage'

interface State {
  step: number
  view: View
  title: string
  sub?: string
  main?: [string, string]
  quiet?: [string, string]
  link?: [string, string]
  display?: Display
  note?: string
  error?: string
  field?: 'name' | 'password' | 'ssid'
  characters?: boolean
  waves?: boolean
  line?: number
  amber?: boolean
  arrow?: Arrow
  bar?: 'region' | 'wait' | 'busy'
}

const search: State = { step: 0, view: 'search', title: 'search.title', sub: 'search.sub', quiet: ['search.stop', 'start'], waves: true }
const own: State = { step: 0, view: 'hot', title: 'own_wifi.title', sub: 'own_wifi.sub', quiet: ['own_wifi.use_bluetooth', 'start'] }
const failed: State = { step: 0, view: 'none', title: 'failed.unreachable_title', sub: 'failed.unreachable', main: ['failed.retry', 'searching'], quiet: ['failed.use_wifi', 'nobt'] }
const connecting: State = { step: 0, view: 'search', title: 'connecting.title' }
const compare: State = { step: 1, view: 'code', title: 'compare.title', sub: 'compare.sub', characters: true, main: ['compare.yes', 'wifi'], quiet: ['compare.no', 'codeno'], link: ['compare.dark_link', 'asleep'] }
const gate: State = { step: 1, view: 'code', title: 'gate.ask.title', sub: 'gate.ask.body', bar: 'wait', note: 'gate.ask.left', quiet: ['expired.cancel', 'start'] }
const wifi: State = { step: 2, view: 'wifi', title: 'wifi.title', line: 0, link: ['region.change', 'pick'] }
const pass: State = { step: 2, view: 'pass', title: 'ssid', field: 'password', main: ['wifi.join', 'joining'], quiet: ['wifi.other', 'wifi'] }
const joining: State = { step: 2, view: 'join', title: 'joining.title', sub: 'joining.sub', line: 0.74, quiet: ['joining.cancel', 'wifi'] }
const joined: State = { step: 2, view: 'joined', title: 'joined.title', sub: 'joined.sub', line: 1, main: ['joined.continue', 'named'] }
const update: State = { step: 3, view: 'pass', display: 'name', title: 'update.title', sub: 'update.sub', main: ['update.install', 'updating'], quiet: ['update.later', 'account'] }
const link: State = { step: 4, view: 'account', title: 'link.title', sub: 'link.sub', main: ['link.open', 'ready'], quiet: ['link.skip', 'ready'] }
const press: State = { step: 4, view: 'knob', title: 'press.title', sub: 'press.sub', arrow: 'press', main: ['press.done', 'ready'] }
const ready: State = { step: 5, view: 'ready', title: 'name', sub: 'done.ready', note: 'done.checks_left', main: ['done.print', 'start'], quiet: ['done.look', 'start'] }

export const states: Record<string, State> = {
  start: { step: 0, view: 'find', title: 'start.title', sub: 'start.sub', main: ['start.search', 'searching'], quiet: ['start.own_wifi', 'nobt'] },
  searching: search,
  chooser: { ...search, title: 'chooser.title', sub: 'chooser.sub', quiet: ['chooser.not_listed', 'none'] },
  found: { step: 0, view: 'found', title: 'found.title', main: ['found.connect', 'code'], quiet: ['found.again', 'searching'] },
  many: { step: 0, view: 'many', title: 'many.title', sub: 'many.sub', quiet: ['found.again', 'searching'] },
  none: { step: 0, view: 'none', title: 'none.title', main: ['none.again', 'searching'], quiet: ['none.own_wifi', 'nobt'] },
  btoff: { step: 0, view: 'find', title: 'btoff.title', sub: 'btoff.sub', quiet: ['btoff.own_wifi', 'nobt'] },
  nobt: own,
  own_wifi: own,
  own_like: own,
  code: compare,
  getting: { step: 1, view: 'found', title: 'compare.getting' },
  slow: { step: 1, view: 'found', title: 'compare.getting', sub: 'compare.connecting_slow' },
  asleep: { step: 1, view: 'knob', title: 'asleep.title', sub: 'asleep.sub', characters: true, arrow: 'turn', main: ['asleep.see', 'code'], quiet: ['asleep.stays', 'nobt'] },
  codeno: { step: 1, view: 'found', title: 'mismatch.title', sub: 'mismatch.sub', main: ['mismatch.again', 'searching'], quiet: ['mismatch.look', 'code'] },
  expired: { ...compare, title: 'expired.title', sub: 'expired.sub', display: 'expired', main: ['expired.again', 'code'], quiet: ['expired.cancel', 'start'], link: undefined },
  gate,
  no_code: { ...failed, title: 'compare.failed_title', sub: 'compare.failed_body' },
  cannot: { ...failed, title: 'compare.cannot_title', sub: 'compare.cannot_body', main: undefined },
  failed,
  connecting,
  preparing: { ...connecting, title: 'connecting.preparing', sub: 'connecting.stay_on_wifi' },
  wifi,
  looking: { ...wifi, sub: 'wifi.looking' },
  nothing: { ...wifi, sub: 'wifi.nothing', main: ['wifi.scan', 'wifi'], quiet: ['wifi.other', 'network'] },
  cable: { ...wifi, sub: 'wifi.cable', main: ['wifi.use_cable', 'joined'] },
  network: { ...pass, title: 'wifi.other', field: 'ssid', main: ['joined.continue', 'wifipass'], quiet: ['wifi.skip', 'skip'] },
  skip: { ...wifi, sub: 'wifi.skip_ask', main: ['wifi.keep', 'wifi'], quiet: ['wifi.skip_yes', 'named'], link: undefined },
  wifipass: pass,
  pick: { ...wifi, title: 'region.label', sub: 'region.pick', main: ['region.confirm', 'region'], quiet: ['region.back', 'wifi'], link: undefined },
  fixed: { ...wifi, note: 'region.at_printer', link: undefined },
  region: { step: 2, view: 'region', title: 'region.title', sub: 'region.sub', line: 0, bar: 'region', quiet: ['region.back', 'wifi'] },
  joining,
  joining_late: { ...joining, note: 'joining.late' },
  wrong: { ...pass, view: 'join', display: 'idle', line: 0.74, amber: true, error: 'wifi.wrong', main: ['wifi.again', 'joining'] },
  wifi_failed: { ...joining, title: 'wifi.failed_title', sub: undefined, amber: true, main: ['wifi.again', 'wifi'] },
  joined,
  no_internet: { ...joined, note: 'joined.no_internet' },
  portal: { ...joined, note: 'joined.portal' },
  named: { step: 3, view: 'name', title: 'name.title', sub: 'name.sub', field: 'name', main: ['name.continue', 'account'], quiet: ['name.back', 'wifi'] },
  update,
  updating: { ...update, title: 'update.updating', sub: 'update.keep_on', bar: 'busy', main: undefined, quiet: undefined },
  current: { ...update, title: 'update.current', sub: undefined, main: ['name.continue', 'account'], quiet: undefined },
  update_failed: { ...update, sub: undefined, error: 'update.failed' },
  account: { step: 4, view: 'account', title: 'account.title', sub: 'account.sub', main: ['account.sign_in', 'ready'], quiet: ['account.not_now', 'ready'] },
  link,
  link_failed: { ...link, error: 'link.failed' },
  link_late: { ...link, note: 'link.late', main: undefined },
  calib: { step: 4, view: 'hot', display: 'name', title: 'calibration.title', sub: 'calibration.sub', quiet: ['calibration.later', 'finishing'] },
  finishing: { step: 4, view: 'dark', display: 'name', title: 'finishing.title', sub: 'finishing.sub', bar: 'busy' },
  finish_failed: { step: 4, view: 'dark', title: 'finishing.title', error: 'finishing.failed', main: ['finishing.again', 'finishing'] },
  press,
  waiting: { ...press, main: undefined, note: 'press.waiting' },
  press_late: { ...press, main: undefined, note: 'press.late' },
  ready,
  calibrated: { ...ready, note: undefined },
  back_to_wifi: { ...ready, note: 'done.back_to_wifi' },
  online: { step: 3, view: 'joined', display: 'idle', line: 1, title: 'not_set_up.title', sub: 'not_set_up.sub', main: ['not_set_up.finish', 'named'], quiet: ['not_set_up.not_now', 'start'] },
  other: { step: 2, view: 'region', display: 'joining', line: 0.4, title: 'elsewhere.title', sub: 'elsewhere.body', note: 'elsewhere.free', quiet: ['elsewhere.close', 'start'] },
  at_printer: { step: 2, view: 'region', title: 'at_printer.title', sub: 'at_printer.body' },
  lost: { step: 2, view: 'join', title: 'reconnecting.title', sub: 'reconnecting.sub', line: 0.46, bar: 'busy', quiet: ['reconnecting.cancel', 'start'] },
  unavailable: { step: 0, view: 'none', title: 'unavailable.title', sub: 'unavailable.body', main: ['unavailable.open', 'nobt'] }
}
states.lost_wifi = { ...states.lost, note: 'reconnecting.check_screen' }
for (const reason of ['unreachable', 'dropped', 'busy', 'not_ready', 'set_up', 'unsupported']) {
  states['failed_' + reason] = { ...failed, title: 'failed.' + reason + '_title', sub: 'failed.' + reason }
}
for (const kind of ['wait', 'held', 'no_answer', 'turned_away']) {
  states['gate_' + kind] = {
    step: 1,
    view: 'code',
    title: 'gate.' + kind + '.title',
    sub: 'gate.' + kind + '.body',
    main: ['wait', 'held'].includes(kind) ? undefined : ['gate.again', 'gate'],
    quiet: gate.quiet
  }
}
