import { describe, expect, it, vi } from 'vitest'
import { printerDirectory, type DirectorySources } from '../directory'
import type { CloudPrinter } from '../api'
import type { CloudNearbyPrinter, LanPrinter } from '../discovery'
import type { InstanceConfig } from '@/store/config/types'
import { cardStopTarget } from '@/services/control/card-stop'
import { sendStop, stopState, useStopRoutes, type StopRoutes } from '@/services/control/emergency-stop'
import { notSameAs, sameAs, stopBy } from '../same-printer'
import { compareNames, printerWords } from '../printer-names'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))

// KAN-13412: a printer that moved to another network showed twice, "Maple, Ready" and "Maple, Not found on this network".
const MAPLE = 'e5cae5ca'.repeat(8)
const OTHER_MAPLE = '1a2b1a2b'.repeat(8)
const NEWT = 'ead9ead9'.repeat(8)
const OFFICE = '192.168.1.50'
const HOTSPOT = '192.168.137.88'

const saved = (name: string, host: string, f: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name, apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, active: false, ...f })
const owned = (id: string, name: string): CloudPrinter =>
  ({ id, name, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null })
const beside = (printerId: string, name: string, ...localAddrs: string[]): CloudNearbyPrinter =>
  ({ printerId, name, model: 'M1', linked: false, localAddrs, secureName: null })
const lan = (id: string | null, name: string, host: string, f: Partial<LanPrinter> = {}): LanPrinter =>
  ({ host, aliases: [host], apiUrl: `http://${host}`, name, endpointId: id, link: { phase: 'unlinked' }, health: { state: 'ready', checkedAt: 1 }, ...f })
const answers = (id: string) => ({ [id]: { reachable: true, state: 'standby', updatedAt: 1 } })

function dir (o: Partial<DirectorySources>) {
  const d = printerDirectory({
    account: [], status: {}, email: null, saved: [], found: [], cloudNearby: [], nearby: [], activeCloudId: null, local: null, searching: false, ...o
  })
  return { ...d, all: [...d.cloud, ...d.local, ...d.found] }
}

describe('one printer, one entry, after it moved to another network', () => {
  it.each(['muon-maple-e5ca', 'Muon-m1-maple-e5ca', 'maple e5ca', 'Maple · E5CA'])('an old address saved as "%s" joins the account printer that answered', name => {
    const d = dir({ account: [owned(MAPLE, 'Maple · E5CA')], status: answers(MAPLE), saved: [saved(name, OFFICE)] })
    expect(d.all).toHaveLength(1)
    expect(d.all[0]).toMatchObject({ endpointId: MAPLE, health: 'online' })
  })

  it('stays one entry when it moves: its key is kept while the address still says who it is', () => {
    const old = saved('Maple', OFFICE)
    const account = [owned(MAPLE, 'Maple · E5CA')]
    const before = dir({ account, saved: [old], cloudNearby: [beside(MAPLE, 'Maple · E5CA', OFFICE)] })
    expect(before.all).toHaveLength(1)
    expect(before.joined).toEqual([{ saved: old, id: MAPLE }])
    const kept = { ...old, endpointId: before.joined![0].id }
    expect(dir({ account, saved: [kept], cloudNearby: [beside(MAPLE, 'Maple · E5CA', HOTSPOT)] }).all).toHaveLength(1)
  })

  it('saved twice, at the hotspot with its key and at the office without', () => {
    const d = dir({
      saved: [saved('fluidd', OFFICE, { mdnsHost: 'muon-maple-e5ca.local' }), saved('Maple · E5CA', HOTSPOT, { endpointId: MAPLE })],
      cloudNearby: [beside(MAPLE, 'Maple · E5CA', HOTSPOT)]
    })
    expect(d.all).toHaveLength(1)
  })

  it('found on this network, and saved at the office without its key', () => {
    const d = dir({ saved: [saved('maple-e5ca', OFFICE)], cloudNearby: [beside(MAPLE, 'Maple · E5CA', HOTSPOT)] })
    expect(d.all).toHaveLength(1)
  })
})

describe('the person is asked when nothing proves it', () => {
  it('an entry called only Maple, and one Maple that answers somewhere else', () => {
    const old = saved('Maple', OFFICE)
    const o = { account: [owned(MAPLE, 'Maple')], status: answers(MAPLE), saved: [old] }
    const d = dir(o)
    expect(d.all).toHaveLength(2)
    expect(d.joined).toEqual([])
    expect(d.questions).toEqual([{ saved: old, id: MAPLE, name: 'Maple', host: OFFICE, why: 'moved' }])
    // Answered: never asked again, one way or the other.
    const no = dir({ ...o, saved: [{ ...old, notSame: [MAPLE] }] })
    expect([no.all.length, no.questions, no.joined]).toEqual([2, [], []])
    const yes = dir({ ...o, saved: [{ ...old, endpointId: MAPLE }] })
    expect([yes.all.length, yes.questions]).toEqual([1, []])
  })

  it('the name and serial are right, but only plain HTTP says so', () => {
    const d = dir({ saved: [saved('Maple · E5CA', OFFICE)], found: [lan(MAPLE, 'Maple · E5CA', HOTSPOT)] })
    expect([d.all.length, d.joined, d.questions!.map(q => q.id)]).toEqual([2, [], [MAPLE]])
    // Not joined. Somebody may have typed that name: its stop goes by that key only once its address names that printer.
    expect([d.local[0].stopId, d.local[0].stopGuess, d.stopIds]).toEqual([MAPLE, true, []])
  })

  it.each([
    ['kept with it', saved('Maple · E5CA', OFFICE, { mdnsHost: 'muon-maple-e5ca.local' })],
    ['as its address', saved('Maple · E5CA', 'muon-maple-e5ca.local')]
  ])('the serial is in the network name %s: its stop goes by that key at once', (_, old) => {
    const d = dir({ saved: [old], found: [lan(MAPLE, 'Maple · E5CA', HOTSPOT)] })
    expect([d.all.length, d.joined, d.local[0].stopId, d.stopIds]).toEqual([2, [], MAPLE, []])
    expect(d.local[0]).not.toHaveProperty('stopGuess')
  })

  it('does not ask about a printer nobody sees now, nor for an entry with no name', () => {
    expect(dir({ saved: [saved('Maple', OFFICE), saved('Maple · E5CA', HOTSPOT, { endpointId: MAPLE })] }).questions).toEqual([])
    expect(dir({ account: [owned(MAPLE, 'Maple')], status: answers(MAPLE), saved: [saved('fluidd', OFFICE)] }).questions).toEqual([])
  })
})

describe('two printers are never one entry', () => {
  it('two printers of one name, in the account and saved: both stay, and the stop of each goes to its own', () => {
    const d = dir({ account: [owned(MAPLE, 'Maple'), owned(OTHER_MAPLE, 'Maple')], status: { ...answers(MAPLE), ...answers(OTHER_MAPLE) }, saved: [saved('Maple', OFFICE)] })
    expect(d.all).toHaveLength(3)
    expect(d.joined).toEqual([])
    expect(d.questions!.map(q => q.id)).toEqual([MAPLE])
  })

  it('two entries of one name without a key stay two', () => {
    expect(dir({ saved: [saved('Maple', OFFICE), saved('Maple', HOTSPOT)] }).all).toHaveLength(2)
  })

  it('another serial is another printer: not joined and not asked', () => {
    const d = dir({ account: [owned(OTHER_MAPLE, 'Maple · 1A2B')], status: answers(OTHER_MAPLE), saved: [saved('Maple · E5CA', OFFICE)] })
    expect([d.all.length, d.joined, d.questions]).toEqual([2, [], []])
  })

  it('two keys that both claim the name and serial: neither gets the entry', () => {
    const d = dir({ saved: [saved('Maple · E5CA', OFFICE)], cloudNearby: [beside(MAPLE, 'Maple · E5CA', HOTSPOT), beside(NEWT, 'Maple · E5CA', '192.168.137.9')] })
    expect(d.joined).toEqual([])
    expect(d.all).toHaveLength(3)
  })

  it('the old address is another printer\'s now: that one keeps its own entry, and the old one its name', () => {
    // Asked only where the entry has nothing but its name: that may have been typed.
    for (const [mdnsHost, asked] of [[undefined, ['named']], ['muon-maple-e5ca.local', []]] as const) {
      const d = dir({ saved: [saved('Maple · E5CA', OFFICE, { mdnsHost })], found: [lan(NEWT, 'Newt · EAD9', OFFICE, { mdnsHost: 'muon-newt-ead9.local' })] })
      expect(d.local).toHaveLength(1)
      expect(d.local[0]).toMatchObject({ name: 'Maple · E5CA', endpointId: null, health: 'offline', host: null })
      expect(d.found.map(e => e.endpointId)).toEqual([NEWT])
      expect([d.joined, d.questions!.map(q => q.why)]).toEqual([[], asked])
    }
  })

  it('and Maple itself, proven on this network, joins its entry without a question', () => {
    const d = dir({ saved: [saved('Maple · E5CA', OFFICE)], found: [lan(NEWT, 'Newt · EAD9', OFFICE)], cloudNearby: [beside(MAPLE, 'Maple · E5CA', HOTSPOT)] })
    expect(d.joined!.map(j => j.id)).toEqual([MAPLE])
    expect([d.all.length, d.questions]).toEqual([2, []])
  })

  it('a secure name belongs to one key: an entry saved at another one is not joined by its name, nor asked about', () => {
    const o = { account: [{ ...owned(MAPLE, 'Maple · E5CA'), secure_name: 'aaaaaaaaaaaaaaaaaaaa.muonlan.net' } as CloudPrinter], status: answers(MAPLE) }
    const at = (name: string) => ({ ...saved('Maple · E5CA', OFFICE), apiUrl: `https://${name}` })
    const other = dir({ ...o, saved: [at('bbbbbbbbbbbbbbbbbbbb.muonlan.net')] })
    expect([other.all.length, other.joined, other.questions]).toEqual([2, [], []])
    expect(dir({ ...o, saved: [at('aaaaaaaaaaaaaaaaaaaa.muonlan.net')] }).all).toHaveLength(1)
  })

  it('the entry Control is connected to is not joined by its name', () => {
    const live = saved('Maple · E5CA', OFFICE)
    const d = dir({ account: [owned(MAPLE, 'Maple · E5CA')], status: answers(MAPLE), saved: [live], local: { apiUrl: live.apiUrl, health: 'online', detail: 'Ready' } })
    expect([d.all.length, d.joined, d.questions]).toEqual([2, [], []])
  })
})

describe('a printer at the address of an entry without a key', () => {
  const at = (entry: InstanceConfig, name: string, o: Partial<DirectorySources> = {}) => dir({ saved: [entry], found: [lan(MAPLE, name, OFFICE)], ...o })

  it.each([
    ['its name', 'Maple', 'Maple · E5CA'],
    ['its serial, under a new name', 'Maple · E5CA', 'Workshop · E5CA']
  ])('takes over its key unasked when %s matches', (_, name, now) => {
    const old = saved(name, OFFICE)
    const d = at(old, now)
    expect([d.all.length, d.joined, d.questions]).toEqual([1, [{ saved: old, id: MAPLE }], []])
  })

  it.each(['Maple · 1A2B', 'Workshop · 1A2B', 'fluidd'])('never does when both network names have a serial and it is another, and does not ask: %s', name => {
    const d = dir({ saved: [saved(name, OFFICE, { mdnsHost: 'muon-maple-1a2b.local' })], found: [lan(MAPLE, 'Maple · E5CA', OFFICE, { mdnsHost: 'muon-maple-e5ca.local' })] })
    expect([d.local[0].endpointId, d.joined, d.questions]).toEqual([null, [], []])
    expect(d.found.map(e => e.endpointId)).toEqual([MAPLE])
    // It is held back from nobody all the same: only the person's "No" does that.
    expect(d.local[0]).not.toHaveProperty('notSame')
  })

  it.each(['Room 1234', 'Office 2026', 'Maple 1A2B', 'Maple · 1A2B'])('asks when the saved name only looks as if it had a serial, and its stop goes to its address: %s', name => {
    const store = { state: { config: { apiUrl: '' } }, getters: {} }
    const entry = saved(name, OFFICE)
    const d = at(entry, 'Maple · E5CA')
    expect([d.joined, d.questions!.map(q => [q.id, q.why])]).toEqual([[], [[MAPLE, 'named']]])
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined } as unknown as StopRoutes)
    const target = cardStopTarget(d.local[0], name, store)
    expect(target).toMatchObject({ id: null, apiUrl: `http://${OFFICE}` })
    expect(target).not.toHaveProperty('notSame')
    // While that printer is open, the card's stop goes over the open connection.
    useStopRoutes({ connected: () => ({ id: MAPLE }), pagePrinter: () => undefined } as unknown as StopRoutes)
    const open = at(entry, 'Maple · E5CA', { local: { apiUrl: entry.apiUrl, endpointId: MAPLE, health: 'online', detail: '' } })
    expect(open.local[0].active).toBe('local')
    expect(cardStopTarget(open.local[0], name, { ...store, state: { config: { apiUrl: entry.apiUrl } } })).toMatchObject({ id: MAPLE, apiUrl: entry.apiUrl, store: expect.anything() })
    useStopRoutes(null)
  })

  it.each([['nothing was saved', 'fluidd', 'Maple · E5CA'], ['the printer gives no name', 'Maple', '']])('asks when %s', (_, name, now) => {
    const old = saved(name, OFFICE)
    const d = at(old, now)
    expect(d.joined).toEqual([])
    expect(d.questions).toEqual([{ saved: old, id: MAPLE, name: now, host: OFFICE, why: 'there' }])
    // "No": it is its own again, and not asked about.
    const no = at({ ...old, notSame: [MAPLE] }, now)
    expect([no.local[0].endpointId, no.joined, no.questions]).toEqual([null, [], []])
  })

  it('asks when two printers have that name, and not once a serial tells them apart', () => {
    const other = { account: [owned(OTHER_MAPLE, 'Maple · 1A2B')], status: answers(OTHER_MAPLE) }
    const d = at(saved('Maple', OFFICE), 'Maple · E5CA', other)
    expect([d.joined, d.questions!.map(q => [q.id, q.why])]).toEqual([[], [[MAPLE, 'there']]])
    expect(at(saved('Maple · E5CA', OFFICE), 'Maple · E5CA', other).joined).toHaveLength(1)
  })

  it('until the answer it is one entry, and its stop goes by the key and to the address, as before', () => {
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined } as unknown as StopRoutes)
    const d = at(saved('fluidd', OFFICE), 'Maple · E5CA')
    expect(d.all).toHaveLength(1)
    const target = cardStopTarget(d.all[0], 'Maple', { state: { config: { apiUrl: '' } }, getters: {} })
    expect(target).toMatchObject({ id: null, apiUrl: `http://${OFFICE}`, alsoBy: MAPLE })
    // Nothing worked out here makes the address wait for proof.
    expect(target).not.toHaveProperty('moved')
    useStopRoutes(null)
  })

  it('goes by the name it was saved with, not by the one the printer there gave it when it was opened', () => {
    const d = at(saved('Maple', OFFICE, { ownName: 'Walnut' }), 'Maple · E5CA')
    expect([d.joined, d.questions!.map(q => q.why)]).toEqual([[], ['named']])
  })

  describe('a name that may be a nickname', () => {
    const NOW = 'Maple · E5CA'
    const nick = saved('Workshop', OFFICE)
    const store = { state: { config: { apiUrl: '' } }, getters: {} }
    const target = (d: ReturnType<typeof dir>) => {
      useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined } as unknown as StopRoutes)
      const t = cardStopTarget(d.local[0], d.local[0].name, store)
      useStopRoutes(null)
      return t
    }

    it('is asked about, and until the answer it is one entry, stopped at its address and by the printer\'s key', () => {
      const d = at(nick, NOW)
      expect([d.all.length, d.joined, d.questions]).toEqual([1, [], [{ saved: nick, id: MAPLE, name: NOW, host: OFFICE, why: 'named' }]])
      expect(target(d)).toMatchObject({ id: null, apiUrl: `http://${OFFICE}`, alsoBy: MAPLE })
      expect(target(d)).not.toHaveProperty('moved')
    })

    it('a key only taken over from another entry at the same address is kept as a guess, until its printer is met there', () => {
      const old = saved('fluidd', OFFICE)
      const keyed = saved('Maple · E5CA', OFFICE, { endpointId: MAPLE })
      expect(dir({ saved: [old, keyed] }).stopIds).toEqual([{ saved: old, id: MAPLE, guess: true }])
      const kept = { ...old, ...stopBy(old, MAPLE, true).changes }
      expect(dir({ saved: [kept, keyed] }).stopIds).toEqual([])
      expect(target(dir({ saved: [kept] }))).toMatchObject({ id: null, alsoBy: MAPLE, alsoGuess: true })
      expect(at(kept, NOW).stopIds).toEqual([{ saved: kept, id: MAPLE }])
      // Met at its address, it was never one.
      expect(at(old, NOW).stopIds).toEqual([{ saved: old, id: MAPLE }])
      expect(target(dir({ saved: [{ ...old, ...stopBy(old, MAPLE).changes }] }))).not.toHaveProperty('alsoGuess')
    })

    it.each([
      ['by the network name of both', 'muon-maple-e5ca.local', 'muon-maple-e5ca.local', true],
      ['not by a name somebody typed', undefined, 'muon-maple-e5ca.local', undefined],
      ['not by the name the printer goes by', 'muon-maple-e5ca.local', undefined, undefined]
    ])('two printers fit, and one is at its address: whether its stop key is the entry\'s own goes %s', (_, mdnsHost, itsHost, own) => {
      const old = saved('Maple · E5CA', OFFICE, { mdnsHost })
      const other = { account: [owned(OTHER_MAPLE, NOW)], status: answers(OTHER_MAPLE) }
      const d = dir({ saved: [old], found: [lan(MAPLE, NOW, OFFICE, { mdnsHost: itsHost })], ...other })
      expect([d.joined, d.stopIds]).toEqual([[], [{ saved: old, id: MAPLE, own }]])
      expect(target(d).alsoOwn).toBe(own)
      // Kept so, it is not saved again, and stays what it was on another network.
      const kept = { ...old, ...stopBy(old, MAPLE, undefined, own as true | undefined).changes }
      const away = dir({ saved: [kept] })
      expect([away.stopIds, target(away).alsoBy, target(away).alsoOwn]).toEqual([[], MAPLE, own])
    })

    it('is not hidden in the entry of a printer saved at the same address on another network', () => {
      const d = dir({ saved: [nick, saved('Maple · E5CA', OFFICE, { endpointId: MAPLE })] })
      expect(d.local.map(e => [e.name, e.endpointId])).toEqual([['Workshop', null], ['Maple · E5CA', MAPLE]])
      expect(target(d)).toMatchObject({ id: null, apiUrl: `http://${OFFICE}` })
      expect(target(d)).not.toHaveProperty('alsoBy')
    })

    it('yes: one entry, under the name the person gave it, also in the account and on another network', () => {
      const yes = { ...nick, ...sameAs(nick, MAPLE, NOW).changes }
      expect(yes).toMatchObject({ endpointId: MAPLE, ownName: 'Workshop' })
      // Opened since, the printer has written its own name over it.
      const opened = { ...yes, name: 'Maple' }
      for (const d of [at(yes, NOW), at(opened, NOW), dir({ saved: [opened] }), dir({ saved: [opened], account: [owned(MAPLE, NOW)] })]) {
        expect([d.all.length, d.all[0].name, d.all[0].endpointId, d.questions]).toEqual([1, 'Workshop', MAPLE, []])
      }
      // Only the same name spelt out is no nickname.
      expect(sameAs(saved('Maple', OFFICE), MAPLE, NOW).changes).toEqual({ endpointId: MAPLE })
    })

    it('no: two entries, each with its name, and not asked again, also while that printer is the open one', () => {
      const no = { ...nick, name: 'Maple', ownName: 'Workshop', notSame: [MAPLE] }
      for (const local of [null, { apiUrl: no.apiUrl, endpointId: MAPLE, health: 'online' as const, detail: '' }]) {
        const d = at(no, NOW, { local })
        expect([d.local[0].name, d.local[0].endpointId, d.local[0].active, d.joined, d.questions]).toEqual(['Workshop', null, null, [], []])
        expect(d.found.map(e => e.endpointId)).toEqual([MAPLE])
        // Its stop goes to its own address and nowhere else.
        expect(target(d)).toMatchObject({ id: null, apiUrl: `http://${OFFICE}`, name: expect.stringContaining(OFFICE), notSame: [MAPLE] })
      }
    })

    it('unanswered: the key is kept for the stop alone, and the stop goes by it on another network after a reload', () => {
      const d = at(nick, NOW)
      expect(d.stopIds).toEqual([{ saved: nick, id: MAPLE }])
      const kept = { ...nick, ...stopBy(nick, MAPLE).changes }
      expect(at(kept, NOW).stopIds).toEqual([])
      const away = dir({ saved: [kept], account: [owned(MAPLE, NOW)] })
      // Not opened, named or joined by it.
      expect([away.all.length, away.local[0].name, away.local[0].endpointId, away.joined]).toEqual([2, 'Workshop', null, []])
      // The address keeps its stop, and that printer gets it too.
      expect(target(away)).toMatchObject({ id: null, apiUrl: `http://${OFFICE}`, alsoBy: MAPLE })
      expect(target(away)).not.toHaveProperty('moved')
      // "No", or another serial, ends it.
      const no = target(dir({ saved: [{ ...kept, ...notSameAs(kept, MAPLE).changes }] }))
      expect(no).toMatchObject({ id: null, notSame: [MAPLE] })
      expect(no).not.toHaveProperty('alsoBy')
      const other = { ...kept, mdnsHost: 'muon-elm-1a2b.local' }
      const proven = dir({ saved: [other], found: [lan(MAPLE, NOW, HOTSPOT, { mdnsHost: 'muon-maple-e5ca.local' })] })
      expect(proven.stopIds).toEqual([{ saved: other, id: null }])
      expect(target(proven)).not.toHaveProperty('alsoBy')
      expect(target(proven)).not.toHaveProperty('notSame')
    })

    it.each([
      ['Newt answers there', { found: [lan(NEWT, 'Newt · EAD9', OFFICE)] }, NEWT],
      ['Muon3D lists Newt there', { cloudNearby: [beside(NEWT, 'Newt · EAD9', OFFICE)] }, null],
      ['a printer without a key answers there', { found: [lan(null, 'Old one', OFFICE)] }, null]
    ])('the kept key goes as soon as %s, on the network the person is on now', (_, seen, instead) => {
      const kept = { ...nick, stopId: MAPLE }
      const d = dir({ saved: [kept], account: [owned(MAPLE, NOW)], status: answers(MAPLE), ...seen })
      expect(d.stopIds).toEqual([{ saved: kept, id: instead }])
      const t = target(d)
      expect([t.id, t.alsoBy, t.apiUrl]).toEqual([null, instead ?? undefined, `http://${OFFICE}`])
    })

    it('no: what takes the stop at its address is not called stopped, and the page says it is not confirmed', async () => {
      vi.useFakeTimers()
      try {
        const stop = target(at({ ...nick, notSame: [MAPLE] }, NOW))
        const send = vi.fn(async () => 'stopped' as const)
        useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, ways: (t: typeof stop) => [{ send, address: t.apiUrl }], whoIsAt: async () => ({ who: 'unknown' }) } as unknown as StopRoutes)
        const outcome = sendStop(stop)
        await vi.advanceTimersByTimeAsync(60_000)
        expect(send).toHaveBeenCalled()
        expect(await outcome).toBe('failed')
        expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven', sentTo: OFFICE })
      } finally {
        useStopRoutes(null)
        vi.useRealTimers()
      }
    })
  })
})

describe('the stop of a joined entry', () => {
  it('is for its key, and its addresses must say they are that printer first', () => {
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined } as unknown as StopRoutes)
    const d = dir({ saved: [saved('Maple · E5CA', OFFICE), saved('Maple · E5CA', HOTSPOT, { endpointId: MAPLE })], viaBluetooth: id => id === MAPLE })
    expect(d.local).toHaveLength(1)
    // The address saved with its key comes first; the old one is kept.
    expect(d.local[0].saved.map(s => s.apiUrl)).toEqual([`http://${HOTSPOT}`, `http://${OFFICE}`])
    expect(cardStopTarget(d.local[0], 'Maple', { state: { config: { apiUrl: '' } }, getters: {} }))
      .toMatchObject({ id: MAPLE, apiUrl: `http://${HOTSPOT}`, moved: true, store: null })
    useStopRoutes(null)
  })
})

describe('the spellings of one name', () => {
  it('reads the name and the serial', () => {
    for (const name of ['Maple · E5CA', 'maple-e5ca', 'muon-maple-e5ca.local', 'muon-m1-maple-e5ca']) expect(printerWords(name)).toMatchObject({ words: ['maple'], serial: 'e5ca' })
    for (const name of ['', 'fluidd', 'Muon3D', 'muon3d.local', '192.168.1.5', '192.168.1.5:7125', '[fe80::1]']) expect(printerWords(name)).toBeNull()
    // Four hex letters that are a word are not a serial.
    expect(printerWords('Print Cafe')).toMatchObject({ words: ['print', 'cafe'], serial: null })
    expect(['Maple · E5CA', 'muon-maple-e5ca.local', 'Room 1234', 'Office 2026'].map(n => printerWords(n)!.written)).toEqual([true, true, false, false])
  })

  it.each([
    [['Maple · E5CA'], ['muon-maple-e5ca'], 'same'],
    [['Bench · E5CA'], ['Maple · E5CA'], 'renamed'],
    [['Maple · E5CA', 'muon-newt-ead9'], ['Maple · E5CA'], 'mixed'],
    [['Maple'], ['Maple · E5CA'], 'alike'],
    [['Newt'], ['Newton · E5CA'], 'unlike'],
    [['Maple · 1A2B'], ['Maple · E5CA'], 'doubtful'],
    [['Room 1234'], ['Maple · E5CA', 'muon-maple-e5ca.local'], 'doubtful'],
    [['Room 1234'], ['Room 1234'], 'alike'],
    [['Lab 1234'], ['Room 1234'], 'unlike'],
    [['maple e5ca'], ['Maple · E5CA'], 'same'],
    [['Maple', 'muon-maple-1a2b.local'], ['Maple · E5CA', 'muon-maple-e5ca.local'], 'other'],
    [['fluidd'], ['Maple'], 'silent']
  ])('%j and %j: %s', (a, b, verdict) => {
    expect(compareNames(a as string[], b as string[])).toBe(verdict)
  })
})
