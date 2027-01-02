/**
 * KAN-2528: a printer whose Bluetooth advert was heard in the last 30 s is
 * never "Offline": it is Nearby, and Bluetooth opens it.
 */
import { describe, expect, it, vi } from 'vitest'
import { buildStatusStrip, cardStatePill, matchesStatusFilter, rowDetail } from '@/services/printers-page/grid'
import { printersPage } from '@/services/printers-page/model'
import { buildConnectionFacts } from '../connection-facts'
import { forgetTries, noteHere, noteLanTry } from '../secure-tries'

import { hasReachableRoute, printerDirectory, type DirectorySources } from '../directory'
import type { CloudPrinter } from '../api'
import type { InstanceConfig } from '@/store/config/types'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { NEARBY_FRESH_MS } from '@/services/muon-ble/heard'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))

const BOXWOOD = 'f1f6920f'.repeat(8)
const NOW = 1_800_000_000_000

it('shows a locked printer without exposing a connect action or Bluetooth details', () => {
  const locked = { printerId: BOXWOOD, name: 'Studio', model: 'M1', linked: true, localAddrs: [], access: 'locked' as const }
  const { found } = directory({ cloudNearby: [locked], nearby: [heard(BOXWOOD, 0)] })
  expect(found).toHaveLength(1)
  expect(found[0]).toMatchObject({ health: 'locked', name: 'Studio', host: null, endpointId: BOXWOOD })
  expect(found[0].row).toBeUndefined()
  expect(found[0].nearby).toBeUndefined()
})

function owned (id: string, online: boolean): CloudPrinter {
  return { id, name: 'Boxwood', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online, online_since: null }
}

function heard (endpointId: string, agoMs: number): NearbyPrinter {
  return {
    deviceId: 'dev-1',
    device: {} as NearbyPrinter['device'],
    localName: 'boxwood-367a',
    display: 'Boxwood · 367A',
    endpointId,
    advert: null,
    heardAt: NOW - agoMs
  }
}

function saved (endpointId: string): InstanceConfig {
  return { name: 'Boxwood', apiUrl: 'http://192.168.1.20', socketUrl: 'ws://192.168.1.20/websocket', active: false, endpointId }
}

function directory (sources: Partial<DirectorySources>) {
  return printerDirectory({
    account: [],
    status: {},
    email: 'jack@example.com',
    saved: [],
    found: [],
    cloudNearby: [],
    nearby: [],
    activeCloudId: null,
    local: null,
    searching: false,
    now: NOW,
    ...sources
  })
}

describe('a printer heard over Bluetooth is not offline (KAN-2528)', () => {
  it('shows an account printer the console calls offline as Nearby while its advert is fresh', () => {
    const [e] = directory({ account: [owned(BOXWOOD, false)], nearby: [heard(BOXWOOD, 5_000)] }).cloud
    expect(e.health).toBe('nearby')
    expect(e.detail).toBe('Nearby · Bluetooth')
    expect(e.nearby).toBeDefined()
  })

  // KAN-14760: what the card says follows the evidence. The way a press takes first was to stay as it was: Bluetooth.
  it('KAN-14760: opens over Bluetooth first whatever its card has to say of it', () => {
    const lost = { account: [owned(BOXWOOD, false)], nearby: [heard(BOXWOOD, 5_000)], cloudNearby: [listed] }
    const old = { [BOXWOOD]: { reachable: true, via: 'relay', state: 'printing', filename: 'part.gcode', updatedAt: NOW - 60_000 } } as DirectorySources['status']
    vi.useFakeTimers({ now: NOW })
    try {
      noteHere(BOXWOOD, 'yes')
      expect(directory(lost).cloud[0]).toMatchObject({ health: 'available', radioFirst: true })
      forgetTries()
      expect(directory({ ...lost, status: old }).cloud[0]).toMatchObject({ health: 'printing', radioFirst: true })
      expect(directory(lost).cloud[0]).toMatchObject({ health: 'nearby', radioFirst: true })
      expect(directory({ ...lost, account: [owned(BOXWOOD, true)] }).cloud[0].radioFirst).toBeUndefined()
      expect(directory({ ...lost, nearby: [heard(BOXWOOD, NEARBY_FRESH_MS + 1)] }).cloud[0].radioFirst).toBeUndefined()
    } finally {
      forgetTries()
      vi.useRealTimers()
    }
  })

  it('is Offline again once the advert is older than the window', () => {
    const [e] = directory({ account: [owned(BOXWOOD, false)], nearby: [heard(BOXWOOD, NEARBY_FRESH_MS + 1)] }).cloud
    expect(e.health).toBe('offline')
  })

  it('is still Offline with no advert at all', () => {
    expect(directory({ account: [owned(BOXWOOD, false)] }).cloud[0].health).toBe('offline')
  })

  it('leaves an online printer as the service reports it', () => {
    const [e] = directory({ account: [owned(BOXWOOD, true)], nearby: [heard(BOXWOOD, 1_000)] }).cloud
    expect(e.health).not.toBe('nearby')
    expect(e.health).not.toBe('offline')
  })

  it('shows a printer saved in this browser and heard over Bluetooth as Nearby, not Offline', () => {
    const [e] = directory({ saved: [saved(BOXWOOD)], nearby: [heard(BOXWOOD, 2_000)] }).local
    expect(e.health).toBe('nearby')
    expect(e.detail).toBe('Nearby · Bluetooth')
  })

  it('shows a saved printer that is not heard as Offline', () => {
    expect(directory({ saved: [saved(BOXWOOD)] }).local[0].health).toBe('offline')
  })

  it.each([null, 'guest@example.test', 'other@example.test'])('keeps a same-named radio sighting separate from a legacy saved printer for %s', email => {
    const old = { ...saved(BOXWOOD), endpointId: undefined, name: 'Boxwood · 367A' }
    const d = directory({ email, saved: [old], nearby: [heard(BOXWOOD, 2000)] })
    expect(d.local[0]).toMatchObject({ endpointId: null, health: 'offline' })
    expect(d.found).toMatchObject([{ endpointId: BOXWOOD, health: 'nearby' }])
  })

  it('does not attach an ambiguous Bluetooth name to a legacy saved printer', () => {
    const old = { ...saved(BOXWOOD), endpointId: undefined, name: 'Boxwood · 367A' }
    const d = directory({ saved: [old], nearby: [heard(BOXWOOD, 2000), { ...heard('abcd'.repeat(16), 500), deviceId: 'dev-2' }] })
    expect(d.local[0]).toMatchObject({ endpointId: null, health: 'offline' })
    expect(d.found.map(e => e.health)).toEqual(['nearby', 'nearby'])
  })

  it('does not bring a previous account\'s printers back (KAN-2249)', () => {
    // No account: only what is saved here and what is heard are listed.
    const d = directory({ account: [], nearby: [heard(BOXWOOD, 1_000)] })
    expect(d.cloud).toHaveLength(0)
  })
})

// KAN-14831: sharing a public connection gives routes to try, not a reply.
const listed = { printerId: BOXWOOD, name: 'M1', model: 'M1', linked: false, localAddrs: [new URL(saved(BOXWOOD).apiUrl).host] }
const listing = (over: Partial<DirectorySources> = {}) => printersPage({
  directory: directory({ cloudNearby: [listed], ...over }), status: over.status ?? {}, signedIn: false, groups: [], activeJob: null, now: NOW
})

it('KAN-14831: an unconfirmed listing is only in All and keeps its opening route', () => {
  const page = listing()
  const [tile] = page.found
  expect(tile.entry).toMatchObject({ health: 'unconfirmed', detail: 'Not checked yet', host: listed.localAddrs[0], row: { action: 'open' } })
  expect(tile).toMatchObject({ state: 'unconfirmed', tone: 'off', label: 'Not checked yet' })
  expect(page.counts.found).toBe(0)
  expect(page.welcome).toBe(false)
  expect(cardStatePill(tile)).toEqual({ label: 'Not checked yet', tone: 'off' })
  expect(rowDetail(tile, false)).toBe('Not checked yet')
  expect(rowDetail(tile, true)).toBe('Not checked yet')
  expect(buildStatusStrip([tile]).items.map(i => i.label)).toEqual(['All · 1', '0 online'])
  expect(matchesStatusFilter(tile, 'finishing', new Set([tile.key]))).toBe(false)
  expect(buildConnectionFacts(tile.entry, { signedIn: false }).onThisNetwork).toBe(false)
  expect(hasReachableRoute({ endpointId: BOXWOOD }, { account: [], found: [], nearby: [], status: {}, cloudNearby: [listed] })).toBe(false)
})

it('KAN-14831: a matching route replaces uncertainty immediately, even after silence', () => {
  try {
    noteHere(BOXWOOD, 'asking')
    expect(listing().found[0].label).toBe('Checking')
    noteHere(BOXWOOD, 'no')
    expect(listing({ elsewhere: () => true }).found[0].label).toBe('Not reachable from here')
    noteLanTry(BOXWOOD, 'up')
    expect(listing({ now: Date.now() }).found[0].state).toBe('here')
    const lan = { endpointId: BOXWOOD, name: listed.name, host: listed.localAddrs[0], link: { phase: 'unlinked' }, health: { state: 'paused' } }
    expect(listing({ found: [lan] as never }).found[0].state).toBe('paused')
  } finally { forgetTries() }
})

it('KAN-14831: permission and browser limits are different from a silent printer', () => {
  expect(listing({ lanAccess: 'denied' }).found[0].label).toBe('Local access blocked')
  expect(listing({ lanAccess: 'prompt' }).found[0].label).toBe('Permission needed')
  expect(listing({ lanAccess: 'unknown' }).found[0].label).toBe("This browser can't check")
})

// KAN-14760: the page's own read of a saved printer that got no answer is a real try that failed. From the list and the read to
// the card: with only the last step tested, the card stayed at "Not checked yet" for good.
it.each([
  ['its secure name', { ...saved(BOXWOOD), apiUrl: 'https://aaaaaaaaaaaaaaaaaaaa.muonlan.net' }, 'aaaaaaaaaaaaaaaaaaaa.muonlan.net'],
  ['its plain address, marked by its key', saved(BOXWOOD), BOXWOOD]
])('KAN-14760: a saved printer that did not answer at %s is not reachable from here, and not before', (_, entry, mark) => {
  const tile = (unread: Record<string, number>) => listing({ saved: [entry], lanAccess: 'granted', unread }).groups[0].tiles[0]
  expect(cardStatePill(tile({})).label).toBe('Not checked yet')
  expect(cardStatePill(tile({ other: NOW })).label).toBe('Not checked yet')
  const failed = tile({ [mark]: NOW })
  expect(cardStatePill(failed)).toEqual({ label: 'Not reachable from here', tone: 'off' })
  expect(rowDetail(failed, false)).toBe('Not reachable from here')
  expect(failed.entry.detail).toBe('Not reachable from here')
})

// KAN-14760: a lock is no evidence that it is off, and the Offline group would take its card and its way in away.
it('KAN-14760: a saved printer listed as locked is not called offline before anything has been tried', () => {
  const [tile] = listing({ saved: [saved(BOXWOOD)], cloudNearby: [{ ...listed, access: 'locked' }] }).groups[0].tiles
  expect(tile).toMatchObject({ state: 'unconfirmed', label: 'Not checked yet' })
})

// KAN-12442: the state names the open question, the line beside it says what answers it. A refusal is no question any more.
it('KAN-14760: a saved printer still says to open it while the browser has not been asked', () => {
  const tile = (lanAccess: DirectorySources['lanAccess']) => listing({ saved: [saved(BOXWOOD)], lanAccess }).groups[0].tiles[0]
  expect(tile('prompt')).toMatchObject({ label: 'Permission needed', detail: 'Open it to connect' })
  expect(rowDetail(tile('prompt'), false)).toBe('Permission needed · Open it to connect')
  // A browser with no such permission (Safari, Firefox): opening a plain address does nothing there, a secure one opens.
  expect(tile('unknown')).toMatchObject({ label: "This browser can't check", detail: '' })
  expect(rowDetail(tile('unknown'), false)).toBe("This browser can't check")
  const secure = { ...saved(BOXWOOD), apiUrl: 'https://aaaaaaaaaaaaaaaaaaaa.muonlan.net' }
  const [named] = listing({ saved: [secure], lanAccess: 'unknown' }).groups[0].tiles
  expect(rowDetail(named, false)).toBe("This browser can't check · Open it to connect")
  // With no name, the printer's own encrypted way opens it as well (KAN-9628).
  const row = { printerId: BOXWOOD, name: 'Boxwood', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt: { port: 4434, cert_hashes: ['aa'] } }
  const [wt] = listing({ saved: [saved(BOXWOOD)], cloudNearby: [row], lanAccess: 'unknown' }).groups[0].tiles
  expect(rowDetail(wt, false)).toContain('Open it to connect')
  expect(rowDetail(tile('denied'), false)).toBe('Local access blocked')
})

it('KAN-14831: a Bluetooth session or status read beats a listing, without inventing Wi-Fi', () => {
  expect(listing({ viaBluetooth: () => true }).found[0]).toMatchObject({ state: 'ready', detail: 'Via Bluetooth' })
  const status = { [BOXWOOD]: { reachable: true, state: 'printing', updatedAt: NOW } } as DirectorySources['status']
  expect(listing({ status }).found[0].state).toBe('printing')
})

// KAN-14831: being unable to ask can outlast a permission dialog.
it('KAN-14831: a blocked prompt wins over an unfinished local check', () => {
  try {
    noteHere(BOXWOOD, 'asking')
    expect(listing({ lanAccess: 'denied' }).found[0].label).toBe('Local access blocked')
  } finally { forgetTries() }
})

// KAN-14831: all supported languages need the same permission distinctions and name placeholder.
it('KAN-14831: all 21 languages carry the listing and opening words', () => {
  const locales = import.meta.glob<{ default: { app: { listing: Record<string, string> } } }>('../../../locales/*.yaml', { eager: true })
  expect(Object.keys(locales)).toHaveLength(21)
  for (const locale of Object.values(locales)) {
    const words = locale.default.app.listing
    expect(Object.keys(words).sort()).toEqual(['blocked', 'checking', 'help', 'hotspot', 'internet', 'moved', 'permission', 'restartIdle', 'silent', 'title', 'unchecked', 'unsaved', 'unsupported'])
    expect(words.title.match(/\{name\}/g)).toHaveLength(1)
    expect(new Set(Object.values(words).map(word => word.trim())).size).toBe(13)
    expect(Object.values(words).join(' ')).not.toMatch(/\d+\.\d+\./)
  }
})

// KAN-14831: a successful identity check isn't a job report. A new listing cannot renew an old answer.
it('KAN-14831: identity alone stays distinct from idle, and a later list needs fresh evidence', async () => {
  const { ConnectingWatch, CONNECTING_LIMIT_MS } = await import('@/services/printers-page/model')
  const connecting = new ConnectingWatch()
  const confirmed = { ...listed, identityAt: NOW, identityCheck: 'answered' as const }
  const page = (now: number) => printersPage({
    directory: directory({ cloudNearby: [confirmed] }), status: {}, signedIn: false, groups: [], activeJob: null, now, connecting
  })
  expect(page(NOW).found[0].state).toBe('here')
  expect(page(NOW + CONNECTING_LIMIT_MS).found[0].state).toBe('here')
  expect(listing().found[0].state).toBe('unconfirmed')
})

// KAN-14831: a locked listing keeps its privacy and existing actions but isn't counted as a live fault.
it('KAN-14831: a locked listing has no online or attention count', () => {
  const [tile] = listing({ cloudNearby: [{ ...listed, access: 'locked' }] }).found
  expect(tile.entry).toMatchObject({ health: 'locked', host: null })
  expect(buildStatusStrip([tile]).items.map(i => i.label)).toEqual(['All · 1', '0 online'])
})

// KAN-14831: a list refresh must not hide a working account session or its current job.
it('KAN-14831: live account readings take precedence over a locked discovery record', () => {
  const status = { [BOXWOOD]: { reachable: true, state: 'printing', updatedAt: NOW, progress: 0.42, filename: 'part.gcode' } } as DirectorySources['status']
  const sources = { account: [owned(BOXWOOD, true)], status, cloudNearby: [{ ...listed, access: 'locked' as const }] }
  const [active] = listing({ ...sources, activeCloudId: BOXWOOD }).groups[0].tiles
  expect(matchesStatusFilter(active, 'online')).toBe(true)
  expect(matchesStatusFilter(active, 'printing')).toBe(true)
  // A second printer gets its job from the status read instead of the active socket.
  expect(listing(sources).groups[0].tiles[0]).toMatchObject({ state: 'printing', job: { progress: 42 } })
})

// KAN-14835: even an online service record does not make a stale or failed read a live route.
it('KAN-14835: only a recent relay answer counts as online through the internet', async () => {
  const { noteNameTry } = await import('../secure-tries')
  const account = [owned(BOXWOOD, true)]
  const tile = (reachable: boolean, updatedAt: number) => listing({
    account, status: { [BOXWOOD]: { reachable, updatedAt, via: 'relay' } }
  }).groups[0].tiles[0]
  try {
    noteNameTry(BOXWOOD, Promise.resolve('late'))
    await Promise.resolve()
    expect(tile(true, NOW).detail).toBe('Online through the internet, not on this network')
    expect(matchesStatusFilter(tile(true, NOW), 'online')).toBe(true)
    expect(matchesStatusFilter(tile(false, NOW), 'online')).toBe(false)
    expect(matchesStatusFilter(tile(true, NOW - 90000), 'online')).toBe(false)
  } finally { forgetTries() }
})

// KAN-14835: a previous socket selection and job must not keep a card online after polling stops.
it('KAN-14835: no online claim from stale or failed relay, only dated jobs', () => {
  const tile = (reachable: boolean) => listing({
    account: [owned(BOXWOOD, true)],
    activeCloudId: BOXWOOD,
    status: { [BOXWOOD]: { reachable, via: 'relay', updatedAt: NOW - 90000, state: 'printing', filename: 'part.gcode' } }
  }).groups[0].tiles[0]
  for (const reachable of [true, false]) {
    const item = tile(reachable)
    expect(matchesStatusFilter(item, 'online')).toBe(true)
    expect(item.detail).not.toMatch(/online|printing/i)
    if (reachable) expect(item).toMatchObject({ stale: true, state: 'printing', job: { file: 'part.gcode', secondsLeft: null } })
    else expect(item.job).toBeNull()
  }
})

// KAN-14835: matching placeholders and separate translated controls are required for every locale.
it('KAN-14835: all 21 languages explain the update warning and offer a retry', () => {
  const locales = import.meta.glob<{ default: { app: { recovery: Record<string, string> } } }>('../../../locales/*.yaml', { eager: true })
  expect(Object.keys(locales)).toHaveLength(21)
  for (const locale of Object.values(locales)) {
    const words = locale.default.app.recovery
    expect(words.warning.match(/\{build\}/g)).toHaveLength(1)
    expect(words.warning).toContain('USB')
    expect(words.warning).toContain('Muon3D')
    expect(words.try.trim()).toBeTruthy()
    expect(words.usb).toContain('USB')
  }
})

// KAN-14835: losing freshness changes the age, never the kind of job.
it.each(['printing', 'paused', 'idle', 'error'])('KAN-14835: keeps the dated %s reading at the relay boundary', state => {
  const tile = (age: number, activeCloudId: string | null) => listing({
    account: [owned(BOXWOOD, true)],
    activeCloudId,
    status: { [BOXWOOD]: { reachable: true, via: 'relay', updatedAt: NOW - age, state, filename: 'part.gcode', progress: 0.43, extruder: { temperature: 200, target: 205 }, bed: { temperature: 60, target: 60 } } }
  }).groups[0].tiles[0]
  const word = state === 'idle' ? 'Idle' : state === 'error' ? 'Error' : state === 'paused' ? 'Paused 43%' : 'Printing 43%'
  for (const active of [null, BOXWOOD]) {
    expect(matchesStatusFilter(tile(29999, active), 'online')).toBe(true)
    for (const age of [30000, 120000]) {
      const item = tile(age, active)
      expect(item.state).toBe(state === 'idle' ? 'ready' : state)
      expect(cardStatePill(item)).toEqual({ label: word + (age === 30000 ? ', 30 sec. ago' : ', 2 min. ago'), tone: 'off' })
      expect(rowDetail(item, false)).toBe(cardStatePill(item).label)
      expect(item.temps).toMatchObject({ nozzle: 200, bed: 60 })
      if (state === 'printing' || state === 'paused') expect(item.job).toMatchObject({ progress: 43, file: 'part.gcode' })
      expect(matchesStatusFilter(item, 'online')).toBe(true)
    }
  }
})

it('KAN-14835: each language names the four last states with a place for age', () => {
  const locales = import.meta.glob<{ default: { app: { last_state: Record<string, string> } } }>('../../../locales/*.yaml', { eager: true })
  expect(Object.keys(locales)).toHaveLength(21)
  for (const locale of Object.values(locales)) {
    const words = locale.default.app.last_state
    expect(Object.keys(words).sort()).toEqual(['error', 'paused', 'printing', 'reading', 'ready'])
    expect(words.reading.match(/\{age\}/g)).toHaveLength(1)
    expect(words.reading.match(/\{state\}/g)).toHaveLength(1)
    expect(new Set(Object.values(words).map(word => word.trim())).size).toBe(5)
  }
})

// KAN-14835: the same gate must cover the print picker.
it('KAN-14835: neither a stale idle read nor a connection without job status permits printing', async () => {
  const { pickable } = await import('@/services/printers-page/pick')
  const { canStart } = await import('@/services/printers-page/model')
  for (const [state, age, allowed] of [['standby', 29999, true], ['standby', 30000, false], [undefined, 0, false]] as const) {
    const [tile] = listing({ account: [owned(BOXWOOD, true)], status: { [BOXWOOD]: { reachable: true, via: 'relay', updatedAt: NOW - age, state } } }).groups[0].tiles
    expect(canStart(tile)).toBe(allowed)
    expect(pickable(tile).ok).toBe(allowed)
  }
})

// KAN-14831: no route attempted or no browser support is not a negative reply.
it('KAN-14831: Only a failed check turns Checking into Not reachable from here', () => {
  try {
    expect(listing().found[0].label).toBe('Not checked yet')
    noteLanTry(BOXWOOD, 'missing')
    expect(listing().found[0].label).toBe('Not checked yet')
    noteLanTry(BOXWOOD, 'failed')
    expect(listing().found[0].label).toBe('Not reachable from here')
    noteLanTry(BOXWOOD, 'asking')
    expect(listing().found[0].label).toBe('Checking')
    forgetTries()
    expect(listing({ cloudNearby: [{ ...listed, identityCheck: 'silent' }] }).found[0].label).toBe('Not reachable from here')
  } finally { forgetTries() }
})

it('KAN-14831: Offline with last seen survives a same-internet listing and local silence', () => {
  const now = Date.now()
  const account = [{ ...owned(BOXWOOD, false), last_seen: Math.floor(now / 1000) - 180 }]
  try {
    for (const failed of [false, true]) {
      if (failed) noteHere(BOXWOOD, 'no')
      const [tile] = listing({ account, now, elsewhere: () => failed }).offline
      expect(tile?.state).toBe('offline')
      expect(cardStatePill(tile, now).label).toBe('Offline · last seen 3 min ago')
    }
  } finally { forgetTries() }
})

it.each(['identity', 'here', 'lan', 'name'])('KAN-14831: a %s reply expires in five minutes even on a refreshed listing', async route => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  try {
    const row = route === 'identity' ? { ...listed, identityAt: NOW, identityCheck: 'answered' as const } : listed
    if (route === 'here') noteHere(BOXWOOD, 'yes')
    if (route === 'lan') noteLanTry(BOXWOOD, 'up')
    if (route === 'name') {
      const { noteNameTry } = await import('../secure-tries')
      noteNameTry(BOXWOOD, Promise.resolve('reached'))
      await Promise.resolve()
    }
    for (const age of [299999, 300000]) {
      vi.setSystemTime(NOW + age)
      const source = { now: NOW + age, cloudNearby: [row], cloudNearbyAt: NOW + age }
      const [tile] = listing(source).found
      expect(tile.state).toBe(age < 300000 ? 'here' : 'unconfirmed')
      expect(buildConnectionFacts(tile.entry, { signedIn: false }).onThisNetwork).toBe(age < 300000)
      expect(hasReachableRoute({ endpointId: BOXWOOD }, { ...source, status: {}, account: [], found: [], nearby: [] })).toBe(age < 300000)
    }
  } finally { forgetTries(); vi.useRealTimers() }
})

// A missing filename is not a missing job. Keep its progress independently.
it('KAN-14835: relay progress and both old heaters survive without a filename', () => {
  const [tile] = listing({
    account: [owned(BOXWOOD, true)],
    status: { [BOXWOOD]: { reachable: true, via: 'relay', updatedAt: NOW - 30000, state: 'printing', progress: 0.43, extruder: { temperature: 200, target: 205 }, bed: { temperature: 60, target: 60 } } }
  }).groups[0].tiles
  expect(tile.label).toMatch(/^Printing 43%, /)
  expect(tile.heaterLines).toEqual([expect.stringContaining('Old 200°'), expect.stringContaining('Old 60°')])
})

it('KAN-14835: idle eligibility ends at thirty seconds between page ticks', async () => {
  const { ConnectingWatch } = await import('@/services/printers-page/model')
  const connecting = new ConnectingWatch()
  const status = { [BOXWOOD]: { reachable: true, via: 'relay' as const, state: 'standby', updatedAt: NOW - 29000 } }
  printersPage({
    directory: directory({ account: [owned(BOXWOOD, true)], status }), status, connecting, now: NOW, groups: [], signedIn: true, activeJob: null
  })
  expect(connecting.nextDue(NOW)).toBe(1000)
})

it('KAN-14835: missing state and invalid dates never imply idle', async () => {
  const { canStart } = await import('@/services/printers-page/model')
  for (const [state, updatedAt] of [[undefined, NOW - 30000], ['standby', NaN], ['standby', NOW + 1000]] as const) {
    const [tile] = listing({
      account: [owned(BOXWOOD, true)],
      status: { [BOXWOOD]: { reachable: true, via: 'relay', updatedAt, state } }
    }).groups[0].tiles
    expect(canStart(tile)).toBe(false)
    expect(cardStatePill(tile).tone).toBe('off')
    expect(cardStatePill(tile).label).not.toMatch(/Idle/)
    expect(cardStatePill(tile).label).toBe(state ? 'State unknown, time unknown' : 'Not checked yet')
  }
})

it.each(['printing', 'paused'] as const)('KAN-14835: a failed poll retains the last successful %s observation', state => {
  const [tile] = listing({
    account: [owned(BOXWOOD, false)],
    status: { [BOXWOOD]: { reachable: false, error: 'offline', updatedAt: NOW, lastContactAt: NOW - 180000, state, progress: 0.43 } }
  }).offline
  expect(tile).toMatchObject({ state: 'offline', lastPrint: state, job: { progress: 43 } })
  expect(cardStatePill(tile, NOW).label).toBe(`Offline · ${state === 'printing' ? 'Printing' : 'Paused'} 43%, 3 min. ago`)
})

it.each(['reconnecting', 'unreachable', 'offline', 'aged'])('KAN-14835: keeps the last job in filters and dates it on every row when %s', error => {
  const page = listing({
    account: [owned(BOXWOOD, true)],
    status: { [BOXWOOD]: { reachable: error === 'aged', via: 'relay', error, updatedAt: NOW - (error === 'aged' ? 120000 : 0), lastContactAt: NOW - 120000, state: 'printing', progress: 0.43 } }
  })
  const item = page.groups[0].tiles[0] ?? page.offline[0]
  expect.soft(item.entry.detail).toContain('Printing 43%, 2 min. ago')
  expect.soft(cardStatePill(item).label).toContain('Printing 43%, 2 min. ago')
  expect.soft(matchesStatusFilter(item, 'printing')).toBe(true)
  // KAN-12453: only one that is called Offline leaves Online. It stays under Printing, and among the prints that run now.
  expect.soft(matchesStatusFilter(item, 'online')).toBe(error !== 'offline')
  expect(page.printingNow).toContain(item)
})

it.each(['missing', 'throwing', 'unsupported'])('KAN-14835: keeps both cards when Intl is %s', kind => {
  const other = 'second'
  try {
    const broken = class { format () { throw new RangeError() } }
    vi.stubGlobal('Intl', kind === 'missing' ? undefined : { RelativeTimeFormat: kind === 'throwing' ? broken : undefined })
    const page = listing({
      account: [owned(BOXWOOD, true), owned(other, true)],
      status: { [BOXWOOD]: { reachable: true, via: 'relay', updatedAt: NOW - 120000, state: 'printing' } }
    })
    expect(page.groups[0].tiles).toHaveLength(2)
    expect(page.groups[0].tiles[0].label).toContain('2 min ago')
  } finally { vi.unstubAllGlobals() }
})

it.each([NaN, Infinity, Number.MAX_VALUE, NOW + 1, undefined])('KAN-14835: gives a plain fallback for time %s', updatedAt => {
  const [item] = listing({
    account: [owned(BOXWOOD, true)],
    status: { [BOXWOOD]: { reachable: true, via: 'relay', updatedAt: updatedAt as number, state: 'paused' } }
  }).groups[0].tiles
  expect(item.label).toBe('Paused, time unknown')
})

it('KAN-14835: silence on an online account printer cannot replace its job with a local permission prompt', () => {
  const page = listing({
    lanAccess: 'prompt',
    account: [owned(BOXWOOD, true)],
    status: { [BOXWOOD]: { reachable: false, updatedAt: NOW, lastContactAt: NOW - 6000, error: 'offline', state: 'printing' } }
  })
  const printer = page.groups[0].tiles[0] ?? page.offline[0]
  expect(printer.label).toContain('Printing, 6 sec. ago')
  expect(printer.lastPrint).toBe('printing')
  expect(page.printingNow).toContain(printer)
})

it('KAN-14835: a local presence reply cannot clear a lost print or permit Resume', () => {
  const page = listing({
    account: [owned(BOXWOOD, true)],
    cloudNearby: [{ ...listed, identityCheck: 'answered', identityAt: NOW }],
    status: { [BOXWOOD]: { reachable: false, updatedAt: NOW, lastContactAt: NOW - 6000, error: 'offline', state: 'paused' } }
  })
  const printer = page.groups[0].tiles[0] ?? page.offline[0]
  expect(printer.lastPrint).toBe('paused')
  expect(matchesStatusFilter(printer, 'attention')).toBe(true)
  expect(page.printingNow).toContain(printer)
})

describe('KAN-14760: of two readings of one printer the newer counts', () => {
  const read = (relayAt: number | undefined, lanAt: number | undefined) => {
    const lan = {
      endpointId: BOXWOOD,
      name: 'Boxwood',
      host: '192.168.1.20',
      link: { phase: 'linked' },
      health: { state: 'printing', checkedAt: lanAt, status: { reachable: true, state: 'printing', filename: 'new.gcode', progress: 0.4, updatedAt: lanAt } }
    }
    const status = { [BOXWOOD]: { reachable: true, via: 'relay', state: 'standby', updatedAt: relayAt } } as unknown as DirectorySources['status']
    const dir = directory({ account: [owned(BOXWOOD, true)], status, found: [lan as never] })
    const page = printersPage({ directory: dir, status, signedIn: true, groups: [], activeJob: null, now: NOW })
    return { entry: dir.cloud[0], tile: page.groups[0].tiles[0] }
  }

  it.each([
    ['an old relay reading', NOW - 120_000, NOW - 1000],
    ['a current but older relay reading', NOW - 5000, NOW - 1000],
    ['a relay reading with no time', undefined, NOW - 1000]
  ])('%s gives way to the local one', (_name, relayAt, lanAt) => {
    const { entry, tile } = read(relayAt, lanAt)
    expect(entry.health).toBe('printing')
    expect(tile).toMatchObject({ state: 'printing', stale: false, job: { file: 'new.gcode', progress: 40 } })
  })

  it.each([
    ['a newer relay reading', NOW - 1000, NOW - 5000],
    ['equal times', NOW - 1000, NOW - 1000],
    ['a local reading with no time', NOW - 1000, undefined],
    ['neither time known', undefined, undefined]
  ])('%s leaves the relay one', (_name, relayAt, lanAt) => {
    const { entry, tile } = read(relayAt, lanAt)
    expect(entry.health).toBe('online')
    expect(tile.job?.file ?? null).toBeNull()
  })
})
