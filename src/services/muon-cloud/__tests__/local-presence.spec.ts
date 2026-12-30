/**
 * KAN-12454, KAN-12455: "On this network" comes only from live evidence, and a card never says it and Offline together.
 * Live evidence: this page's LAN probe, an open local session, a secure name reached lately, or an identity reply on a current listing. Anything else, or anything old, is not "here".
 */
import { describe, expect, it, vi } from 'vitest'
import { printerDirectory, type DirectorySources } from '../directory'
import type { CloudPrinter } from '../api'
import type { CloudNearbyPrinter, LanPrinter } from '../discovery'
import { buildStatusStrip, stripCandidateTiles } from '@/services/printers-page/grid'
import { printersPage, type PageSources } from '@/services/printers-page/model'
import { CLOUD_NEARBY_REFRESH_MS, CLOUD_NEARBY_TTL_MS, freshNearby, hasLiveLocalEvidence, offlineForBrowser, presenceClock, presenceState } from '../local-presence'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))
const secure = vi.hoisted(() => ({ reached: new Set<string>() }))
vi.mock('@/services/secure-origin/hosted', () => ({
  secureNameOf: (p?: { secure_name?: unknown } | null) => (typeof p?.secure_name === 'string' ? p.secure_name : null),
  knownReachable: (name: string) => secure.reached.has(name),
  forgetSecureReach: vi.fn()
}))

const ID = 'ab12'.repeat(16)
const NOW = 1_800_000_000_000
const SECOND = 1000

const account: CloudPrinter = { id: ID, name: 'Maple', model: 'M1', version: '1', online: true, last_seen: NOW / 1000, online_since: null, linked_at: 0 }
const beside: CloudNearbyPrinter = { printerId: ID, name: 'Maple', model: 'M1', linked: true, localAddrs: ['192.168.1.9'], secureName: null }
const lan = { host: '192.168.1.9', apiUrl: 'http://192.168.1.9', endpointId: ID, name: 'Maple', link: { phase: 'unlinked' } } as unknown as LanPrinter

function sources (over: Partial<DirectorySources>): DirectorySources {
  return { account: [account], status: {}, email: null, saved: [], found: [], cloudNearby: [], nearby: [], activeCloudId: null, local: null, searching: false, now: NOW, ...over }
}

/** The Printers page as `online` and the service's list (read `readAgo` ms ago) say. */
function page (over: Partial<DirectorySources>, online = true, readAgo = 1 * SECOND) {
  const directory = printerDirectory(sources({ cloudNearbyAt: NOW - readAgo, presenceNow: NOW, ...over }))
  return printersPage({ directory, groups: [], status: over.status ?? {}, activeJob: null, signedIn: true, now: NOW, online } as PageSources)
}
const only = (p: ReturnType<typeof page>) => [...p.groups.flatMap(g => g.tiles), ...p.offline][0]
const strip = (p: ReturnType<typeof page>) => buildStatusStrip(stripCandidateTiles(p)).items

describe('the age of the service list', () => {
  it('uses a list of unknown age as given, and a recent one', () => {
    expect(freshNearby({ cloudNearby: [beside] })).toEqual([beside])
    expect(freshNearby({ cloudNearby: [beside], cloudNearbyAt: NOW - 1, presenceNow: NOW })).toEqual([beside])
  })

  it('refreshes inside its lifetime, which is three refreshes', () => {
    expect(CLOUD_NEARBY_TTL_MS).toBe(3 * CLOUD_NEARBY_REFRESH_MS)
  })

  it('drops the list at its lifetime, by the presence clock, else now', () => {
    expect(freshNearby({ cloudNearby: [beside], cloudNearbyAt: NOW - CLOUD_NEARBY_TTL_MS + 1, presenceNow: NOW })).toHaveLength(1)
    expect(freshNearby({ cloudNearby: [beside], cloudNearbyAt: NOW - CLOUD_NEARBY_TTL_MS, presenceNow: NOW })).toEqual([])
    expect(freshNearby({ cloudNearby: [beside], cloudNearbyAt: NOW - CLOUD_NEARBY_TTL_MS, now: NOW })).toEqual([])
  })

  it('uses a list that was never stamped as given: invalidation empties the list instead', () => {
    expect(freshNearby({ cloudNearby: [beside], cloudNearbyAt: 0, presenceNow: NOW })).toEqual([beside])
  })

  it('judges by the real time when nothing moved the clock', () => {
    presenceState.now = Date.now() - 2 * CLOUD_NEARBY_TTL_MS
    const readAt = Date.now() - CLOUD_NEARBY_TTL_MS
    expect(freshNearby({ cloudNearby: [beside], cloudNearbyAt: readAt, presenceNow: presenceClock() })).toEqual([])
  })
})

describe('live local evidence', () => {
  const none = { active: null } as const
  it('is a LAN probe, an open local session, or a secure name reached lately; not an account printer alone', () => {
    secure.reached.clear()
    expect(hasLiveLocalEvidence({ ...none, cloud: { secure_name: 'maple.muonlan.net' } })).toBe(false)
    expect(hasLiveLocalEvidence({ ...none, lan: {} })).toBe(true)
    expect(hasLiveLocalEvidence({ active: 'local' })).toBe(true)
    expect(hasLiveLocalEvidence({ active: 'cloud' })).toBe(false)
    secure.reached.add('maple.muonlan.net')
    expect(hasLiveLocalEvidence({ ...none, cloud: { secure_name: 'maple.muonlan.net' } })).toBe(true)
    expect(hasLiveLocalEvidence({ ...none, beside: { secureName: 'maple.muonlan.net' } })).toBe(true)
    secure.reached.clear()
  })

  it('makes an account printer offline for a browser with no network, unless something local or Bluetooth answers', () => {
    expect(offlineForBrowser({ active: null, cloud: {} }, false)).toBe(true)
    expect(offlineForBrowser({ active: null, cloud: {} }, true)).toBe(false)
    expect(offlineForBrowser({ active: null, cloud: {}, lan: {} }, false)).toBe(false)
    expect(offlineForBrowser({ active: 'local', cloud: {} }, false)).toBe(false)
    expect(offlineForBrowser({ active: null, cloud: {}, route: 'bluetooth' }, false)).toBe(false)
    expect(offlineForBrowser({ active: null }, false)).toBe(false)
  })
})

describe('On this network, from the service list (KAN-12455)', () => {
  it('shows it while the list is recent', () => {
    // KAN-14831: even a fresh listing needs this browser's own answer.
    expect(only(page({ cloudNearby: [beside] })).state).toBe('connecting')
    expect(only(page({ cloudNearby: [{ ...beside, identityAt: NOW, identityCheck: 'answered' }] }))).toMatchObject({ state: 'here', label: 'On this network' })
  })

  it('clears it once the list is older than its lifetime: moved off the LAN, nothing refreshed', () => {
    const p = page({ cloudNearby: [beside] }, true, CLOUD_NEARBY_TTL_MS)
    expect(only(p).state).not.toBe('here')
    expect(only(p).entry.detail.toLowerCase()).not.toContain('on this network')
    expect(only(p).entry.beside).toBeUndefined()
  })

  it('clears it on a network switch, which empties the list until it is read again', () => {
    expect(only(page({ cloudNearby: [] })).state).not.toBe('here')
  })

  it('comes back when the list is read again', () => {
    expect(only(page({ cloudNearby: [beside] }, true, CLOUD_NEARBY_TTL_MS)).state).not.toBe('here')
    expect(only(page({ cloudNearby: [beside] }, true, 0)).state).toBe('connecting')
    expect(only(page({ cloudNearby: [{ ...beside, identityAt: NOW, identityCheck: 'answered' }] }, true, 0)).state).toBe('here')
  })

  it('does not list a printer from a stale list as found nearby, as after a reload', () => {
    const stranger = { ...beside, printerId: 'cd34'.repeat(16), name: 'Cedar' }
    expect(page({ account: [], cloudNearby: [stranger] }).found).toHaveLength(1)
    expect(page({ account: [], cloudNearby: [stranger] }, true, CLOUD_NEARBY_TTL_MS + 1).found).toHaveLength(0)
  })

  it('moves from on the LAN to off it: the probe is lost and the list lapses', () => {
    expect(only(page({ found: [lan], cloudNearby: [beside] })).entry.lan).toBeDefined()
    const away = page({ found: [], cloudNearby: [beside] }, true, CLOUD_NEARBY_TTL_MS)
    expect(only(away).state).not.toBe('here')
    expect(only(away).entry.lan).toBeUndefined()
  })
})

describe('Offline and On this network never both (KAN-12454)', () => {
  const ready = { [ID]: { reachable: true, state: 'ready', updatedAt: NOW } } as unknown as DirectorySources['status']

  it('goes online, offline, online again: the card and the offline count agree each time', () => {
    const online = page({ status: ready, cloudNearby: [beside] }, true)
    expect(only(online).state).not.toBe('offline')
    expect(strip(online).some(i => i.id === 'offline')).toBe(false)

    const gone = page({ status: ready, cloudNearby: [beside] }, false)
    expect(only(gone)).toMatchObject({ state: 'offline', label: 'Offline · Idle, 0 sec. ago' })
    expect(gone.counts.offline).toBe(1)
    expect(strip(gone).find(i => i.id === 'offline')?.count).toBe(1)

    const back = page({ status: ready, cloudNearby: [beside] }, true)
    expect(only(back).state).not.toBe('offline')
    expect(back.counts.offline).toBe(0)
  })

  it('shows a stale same-network list as Offline when the browser is offline, not as here', () => {
    const p = page({ cloudNearby: [beside] }, false, 5 * 60 * SECOND)
    expect(only(p).state).toBe('offline')
    expect(only(p).state).not.toBe('here')
  })

  it('still shows here for a printer this page reached on the LAN with the browser offline', () => {
    const p = page({ found: [lan], cloudNearby: [] }, false)
    expect(only(p).entry.lan).toBeDefined()
    expect(only(p)).toMatchObject({ state: 'here', label: 'On this network' })
    expect(p.counts.offline).toBe(0)
  })

  it('keeps a printer with an open local session out of Offline', () => {
    const saved = { name: 'Maple', apiUrl: 'http://192.168.1.9', socketUrl: 'ws://192.168.1.9/websocket', endpointId: ID, active: true }
    const directory = printerDirectory(sources({ saved: [saved] as never, local: { apiUrl: 'http://192.168.1.9', endpointId: ID, health: 'online', detail: 'Ready' } }))
    const p = printersPage({ directory, groups: [], status: {}, activeJob: null, signedIn: true, now: NOW, online: false } as PageSources)
    expect(only(p).state).not.toBe('offline')
  })
})
