/**
 * Today's order of ways for every asker (KAN-12771). A row reads `way+ms(needs)?when`: started `ms` after the
 * one before it, what it takes first, and when it is tried at all.
 */
import { describe, expect, it } from 'vitest'
import { plan, RULES } from '../plan'
import type { Asker, HeldMode, Plan, PlanBrowser, PlanPrinter } from '../plan'

const ASKERS = Object.keys(RULES) as Asker[]

const HOSTED: PlanBrowser = { hosted: true, pageHost: 'control.muon3d.com', localNetwork: 'granted', webTransport: true, bluetooth: true }
const SERVED: PlanBrowser = { ...HOSTED, hosted: false, pageHost: 'muon-newt-0001.local', localNetwork: 'unsupported' }

function printer (over: Partial<PlanPrinter> = {}): PlanPrinter {
  return {
    open: false,
    account: { online: true },
    secureName: 'abc.muonlan.net',
    webTransport: true,
    address: '192.168.1.20',
    plain: { known: ['192.168.1.20', 'muon-newt-0001.local'], listed: ['192.168.1.20'] },
    plainChosen: false,
    openedPlainBefore: false,
    bluetooth: 'heard',
    held: { mode: null, relay: false, bluetooth: false },
    ...over
  }
}

const held = (mode: HeldMode | null, o: Partial<PlanPrinter['held']> = {}) => ({ mode, relay: false, bluetooth: false, ...o })

const read = (p: Plan) => p.tries.map(t => t.way +
  (t.startAfterMs ? `+${t.startAfterMs}` : '') +
  (t.needs === 'nothing' ? '' : `(${t.needs})`) +
  (t.when ? `?${t.when}` : '') +
  (t.nameGate ? '?name-not-blocked' : '')).join(' ')

const PLAIN = 'plain(consent)?not-on-webtransport'
const GATED = `${PLAIN}?name-not-blocked`
const LATE = 'secure-name?name-was-slow'
const SECURE = 'secure-name webtransport+700'

const offline = { account: { online: false } }
const noAccount = { account: null }
const nameOnly = { webTransport: false }
const nameless = { secureName: null }
const noBluetooth = { bluetooth: null }

const ROWS: Array<[string, Asker, Partial<PlanPrinter>, string, Partial<PlanBrowser>?]> = [
  ['online', 'account-card', {}, `${SECURE} muon3d bluetooth ${PLAIN} ${LATE}`],
  ['online, no Bluetooth', 'account-card', noBluetooth, `${SECURE} muon3d ${PLAIN} ${LATE}`],
  ['offline, heard', 'account-card', offline, `${SECURE} bluetooth ${PLAIN} muon3d bluetooth ${LATE}`],
  ['offline, unheard', 'account-card', { ...offline, ...noBluetooth }, `${SECURE} ${PLAIN} muon3d ${LATE}`],
  ['only Bluetooth hears it', 'account-card', { ...offline, onlyHeardOverBluetooth: true }, 'bluetooth'],
  ['open already', 'account-card', { open: true }, 'current'],
  ['relay chosen', 'account-card', { held: held(null, { relay: true }) }, 'muon3d bluetooth webtransport plain(consent)?not-on-webtransport'],
  ['menu choice is forgotten by the click', 'account-card', { held: held('cloud') }, `${SECURE} muon3d bluetooth ${PLAIN} ${LATE}`],
  ['no name', 'account-card', { ...nameless, ...noBluetooth }, `webtransport muon3d ${PLAIN}`],
  ['name only', 'account-card', { ...nameOnly, ...noBluetooth }, `secure-name muon3d plain ${LATE}`],
  ['slow before', 'account-card', { slowName: true, ...noBluetooth }, `secure-name webtransport+250 muon3d ${PLAIN} ${LATE}`],
  ['question open, offline', 'account-card', { ...offline, ...noBluetooth }, `secure-name(permission) webtransport+26000 plain(consent)?not-on-webtransport muon3d ${LATE}`, { localNetwork: 'prompt' }],
  ['permission refused', 'account-card', noBluetooth, `${SECURE} muon3d ${LATE}`, { localNetwork: 'denied' }],
  ['served page, answering', 'account-card', { answering: true }, 'direct muon3d bluetooth', SERVED],
  ['served page, elsewhere', 'account-card', noBluetooth, 'muon3d', SERVED],

  ['online', 'saved-card', {}, `${SECURE} muon3d bluetooth ${PLAIN} ${LATE}`],
  ['not on an account', 'saved-card', noAccount, `${SECURE} bluetooth ${PLAIN} ${LATE}`],
  ['nothing better', 'saved-card', { ...noAccount, ...noBluetooth }, `${SECURE} ${PLAIN} ${LATE}`],
  ['heard, no account', 'saved-card', { ...noAccount, ...nameless }, `webtransport ${PLAIN} bluetooth`],
  ['relay chosen is not looked at', 'saved-card', { held: held(null, { relay: true }), ...noAccount, ...noBluetooth }, `${SECURE} ${PLAIN} ${LATE}`],
  ['menu route held', 'saved-card', { held: held('cloud') }, `${SECURE} ${PLAIN} ${LATE}`],
  ["on the page's own name", 'account-card', { ...noBluetooth }, 'muon3d webtransport plain(consent)?not-on-webtransport', { pageHost: 'abc.muonlan.net' }],
  ['served page', 'saved-card', {}, 'direct', SERVED],

  ["the account's own, offline", 'found-tile', offline, 'muon3d'],
  ["the account's own, name only", 'found-tile', nameOnly, 'muon3d'],
  ["the account's own, online and listed", 'found-tile', {}, `${SECURE} muon3d bluetooth ${PLAIN} ${LATE}`],
  ['a stranger', 'found-tile', { ...noAccount, ...noBluetooth }, `${SECURE} ${PLAIN} ${LATE}`],

  ['picked', 'connect-locally', {}, `${SECURE} ${PLAIN} ${LATE}`],
  ['picked while Muon3D is held', 'connect-locally', { held: held('cloud', { relay: true }) }, `${SECURE} ${PLAIN} ${LATE}`],
  ['served page', 'connect-locally', {}, 'direct', SERVED],

  ['picked', 'pick-muon3d', {}, 'muon3d'],
  ['no account', 'pick-muon3d', noAccount, ''],
  ['heard', 'pick-bluetooth', {}, 'bluetooth'],
  ['chooser', 'pick-bluetooth', noBluetooth, 'bluetooth(permission)'],
  ['no Bluetooth here', 'pick-bluetooth', {}, '', { bluetooth: false }],

  ['account address', 'reload', {}, `${SECURE} muon3d ${LATE}`],
  ['Connect locally held', 'reload', { held: held('lan') }, `${SECURE} ${LATE}`],
  ['Connect locally held, opened plain before', 'reload', { held: held('lan'), openedPlainBefore: true }, `${SECURE} ${LATE} ${PLAIN}`],
  ['relay chosen', 'reload', { held: held(null, { relay: true }) }, 'muon3d'],
  ['Bluetooth held', 'reload', { held: held('ble', { bluetooth: true }) }, 'bluetooth'],
  ['saved, never plain', 'reload', { ...noAccount, savedAs: 'plain' }, `${SECURE} ${LATE}`],
  ['saved, opened plain before', 'reload', { ...noAccount, savedAs: 'plain', openedPlainBefore: true, plainChosen: true }, `${SECURE} plain?not-on-webtransport ${LATE}`],
  ["the account's, saved at a plain address", 'reload', { savedAs: 'plain', openedPlainBefore: true }, `${SECURE} muon3d ${LATE}`],
  ["the account's, saved by name", 'reload', { savedAs: 'secure-name', openedPlainBefore: true, plainChosen: true }, `${SECURE} muon3d plain?not-on-webtransport ${LATE}`],
  ["the account's, saved by name, relay chosen", 'reload', { savedAs: 'secure-name', held: held(null, { relay: true }) }, 'muon3d'],
  ["the account's, saved by name, Bluetooth held", 'reload', { savedAs: 'secure-name', held: held('ble', { bluetooth: true }) }, 'bluetooth'],
  ["the account's, saved by name, Muon3D in the menu", 'reload', { savedAs: 'secure-name', held: held('cloud'), openedPlainBefore: true }, `${SECURE} muon3d ${LATE}`],
  ['relay chosen, then Connect locally', 'reload', { held: held('lan', { relay: true }) }, 'muon3d'],
  ['saved, Connect locally held', 'reload', { savedAs: 'secure-name', held: held('lan') }, `${SECURE} ${LATE}`],
  ['saved by name, Muon3D held', 'reload', { ...noAccount, savedAs: 'secure-name', held: held('cloud') }, 'secure-name'],
  ['saved plain, relay chosen', 'reload', { ...noAccount, savedAs: 'plain', held: held(null, { relay: true }) }, `${SECURE} ${LATE}`],
  ['served page, saved', 'reload', { savedAs: 'plain' }, 'direct', SERVED],
  ['served page, account', 'reload', {}, 'muon3d', SERVED],

  ['from nothing', 'automatic-move', {}, 'secure-name webtransport muon3d bluetooth'],
  ['from Muon3D', 'automatic-move', { movingFrom: 'cloud' }, 'secure-name webtransport'],
  ['from Bluetooth', 'automatic-move', { movingFrom: 'ble' }, 'secure-name webtransport muon3d'],
  ['from this network', 'automatic-move', { movingFrom: 'lan' }, ''],
  ['no name', 'automatic-move', { ...nameless, ...noBluetooth }, 'muon3d'],
  ['relay just lost', 'automatic-move', { account: { online: true, relayJustLost: true }, ...noBluetooth }, 'secure-name webtransport'],
  ['a route held', 'automatic-move', { held: held('ble') }, ''],
  ['offline device', 'automatic-move', {}, '', { offline: true }],
  ['radio off', 'automatic-move', {}, 'secure-name webtransport muon3d', { radioOff: true }],
  ['served page', 'automatic-move', noBluetooth, 'direct muon3d', SERVED],

  ['signed out', 'signed-out', { ...noAccount, ...noBluetooth }, `${SECURE} ${GATED} ${LATE}`],
  ['signed out, heard, no listing', 'signed-out', { ...noAccount, ...nameOnly }, `secure-name bluetooth plain?name-not-blocked ${LATE}`],
  ['signed in', 'signed-out', {}, `${SECURE} muon3d bluetooth ${GATED} ${LATE}`],
  ['signed out, no name', 'signed-out', { ...noAccount, ...noBluetooth, ...nameless }, 'webtransport'],

  ['open', 'print', { open: true }, 'current'],
  ['answering', 'print', { answering: true }, 'direct muon3d bluetooth'],
  ['not answering', 'print', {}, 'muon3d bluetooth direct'],
  ['only Bluetooth hears it', 'print', { ...offline, onlyHeardOverBluetooth: true }, 'bluetooth direct'],
  ['listed offline, heard', 'print', offline, 'muon3d bluetooth direct'],
  ['open on this network, Muon3D held', 'print', { open: true, movingFrom: 'lan', held: held('cloud') }, 'muon3d'],
  ['open over Muon3D, Muon3D held', 'print', { open: true, movingFrom: 'cloud', held: held('cloud') }, 'current'],
  ['saved only', 'print', { ...noAccount, ...noBluetooth }, 'direct'],
  ['Bluetooth held', 'print', { held: held('ble') }, 'bluetooth'],
  ['Muon3D held', 'print', { held: held('cloud') }, 'muon3d'],
  ['Connect locally held', 'print', { held: held('lan') }, 'direct']
]

describe("today's order, asker by asker", () => {
  it.each(ROWS)('%s: %s', (_, asker, over, expected, browser) => {
    const served = browser === SERVED
    expect(read(plan(printer(over), served ? SERVED : { ...HOSTED, ...browser }, asker))).toBe(expected)
  })

  it('has a row for every asker', () => {
    expect([...new Set(ROWS.map(r => r[1]))].sort()).toEqual([...ASKERS].sort())
  })
})

/** Every combination of what differs between one printer, browser and asker and the next. */
function * combinations (): Generator<[PlanPrinter, PlanBrowser]> {
  for (const account of [null, { online: true }, { online: false }]) {
    for (const secureName of ['abc.muonlan.net', null]) {
      for (const webTransport of [true, false]) {
        for (const bluetooth of ['heard', 'granted', null] as const) {
          for (const mode of [null, 'auto', 'lan', 'cloud', 'ble'] as const) {
            for (const savedAs of [null, 'secure-name', 'plain'] as const) {
              for (const openedPlainBefore of [true, false]) {
                const p = printer({ account, secureName, webTransport, bluetooth, held: held(mode), savedAs, openedPlainBefore })
                yield [p, SERVED]
                for (const localNetwork of ['granted', 'prompt', 'denied', 'unsupported'] as const) yield [p, { ...HOSTED, localNetwork }]
              }
            }
          }
        }
      }
    }
  }
}

/** The rest of what a caller can know, crossed over the shapes that decide the order. */
function * situations (): Generator<[PlanPrinter, PlanBrowser]> {
  const browsers: PlanBrowser[] = [HOSTED, SERVED, { ...HOSTED, radioOff: true }, { ...HOSTED, offline: true },
    { ...HOSTED, bluetooth: false }, { ...HOSTED, webTransport: false }, { ...HOSTED, pageHost: 'abc.muonlan.net' }]
  const toggles: Array<Partial<PlanPrinter>> = [{ open: true }, { answering: true }, { held: held(null, { relay: true }) },
    { held: held('ble', { bluetooth: true }) }, { onlyHeardOverBluetooth: true }, { slowName: true }, { plainChosen: true },
    { address: null }, { plain: { known: [], listed: [] } }, { savedAs: 'secure-name' }, { savedAs: 'plain' }]
  for (const account of [null, { online: true }, { online: false }, { online: true, relayJustLost: true }]) {
    for (const secureName of ['abc.muonlan.net', null]) {
      for (const bluetooth of ['heard', null] as const) {
        for (const movingFrom of [null, 'lan', 'cloud', 'ble'] as const) {
          const base = { account, secureName, bluetooth, movingFrom }
          // Every pair of toggles, each one alone included.
          for (let i = 0; i < toggles.length; i++) {
            for (let j = i; j < toggles.length; j++) {
              for (const b of browsers) yield [printer({ ...base, ...toggles[i], ...toggles[j] }), b]
            }
          }
        }
      }
    }
  }
}

/** Where each asker may put the plain address. */
const PLACE: Record<Asker, 'after-others' | 'first-unless-better' | 'at-once' | 'if-opened-before' | 'never'> = {
  'account-card': 'after-others',
  'saved-card': 'first-unless-better',
  'found-tile': 'first-unless-better',
  'connect-locally': 'at-once',
  'pick-muon3d': 'never',
  'pick-bluetooth': 'never',
  reload: 'if-opened-before',
  'automatic-move': 'never',
  'signed-out': 'after-others',
  print: 'never'
}
const ASKS_OFFLINE: Asker[] = ['account-card', 'pick-muon3d', 'reload', 'print']

describe('over every asker and combination', () => {
  const all = [...combinations(), ...situations()].flatMap(([p, b]) => ASKERS.map(asker => ({ p, b, asker, plan: plan(p, b, asker) })))
  const broken = (bad: (c: typeof all[number]) => boolean) => all.filter(bad).slice(0, 3).map(c => `${c.asker}: ${read(c.plan)} ${JSON.stringify([c.p, c.b])}`)
  const ways = (p: Plan) => p.tries.map(t => t.way)

  it('says of every way of the page that it is tried or why not', () => {
    expect(broken(c => (c.b.hosted ? ['secure-name', 'webtransport', 'muon3d', 'bluetooth', 'plain'] : ['direct', 'muon3d', 'bluetooth'])
      .some(way => ways(c.plan).includes(way as never) === c.plan.skipped.some(s => s.way === way)))).toEqual([])
  })

  it('never tries an address without encryption from a page a printer serves, or one the browser shuts', () => {
    expect(broken(c => ways(c.plan).includes('plain') && (!c.b.hosted || c.b.localNetwork === 'denied' || c.b.localNetwork === 'unsupported'))).toEqual([])
  })

  it('places the plain address as each asker does', () => {
    expect(broken(c => {
      const at = ways(c.plan).indexOf('plain')
      if (at < 0) return false
      const after = ways(c.plan).slice(at + 1)
      switch (PLACE[c.asker]) {
        case 'never': return true
        case 'if-opened-before': return !c.p.openedPlainBefore
        case 'at-once': return after.includes('muon3d') || after.includes('bluetooth')
        // Before Muon3D only where neither Muon3D nor a name heard over Bluetooth is there.
        case 'first-unless-better': return after.includes('muon3d') || (after.includes('bluetooth') && !!c.p.account?.online)
        // After them; a printer the account calls offline is still asked through Muon3D afterwards.
        case 'after-others': return after.includes('muon3d') && !!c.p.account?.online
      }
    })).toEqual([])
  })

  it('asks Muon3D about a printer called offline only where the asker does', () => {
    expect(broken(c => ways(c.plan).includes('muon3d') && !!c.p.account && !c.p.account.online && !ASKS_OFFLINE.includes(c.asker) &&
      // A found tile of the account's own goes straight to Muon3D, and a saved printer's Muon3D way is online only.
      !(c.asker === 'found-tile' && c.b.hosted))).toEqual([])
  })

  it("keeps a chosen route's one way to itself", () => {
    expect(broken(c => c.asker === 'pick-muon3d' && ways(c.plan).some(w => w !== 'muon3d'))).toEqual([])
    expect(broken(c => c.asker === 'pick-bluetooth' && ways(c.plan).some(w => w !== 'bluetooth'))).toEqual([])
  })
})
