import { describe, expect, it, vi } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { LanPrinter } from '@/services/muon-cloud/discovery'
import type { PrintersPage, PrinterTile } from '@/services/printers-page/model'
import { alreadyListed, listedPrinters } from '../listed-printers'

vi.mock('@/services/muon-cloud/discovery', () => ({}))

function tile (key: string, overrides: Partial<DirectoryEntry>): PrinterTile {
  const entry: DirectoryEntry = {
    key,
    name: 'Ferret',
    section: 'found',
    endpointId: null,
    health: 'available',
    detail: '',
    host: null,
    active: null,
    linkedTo: 'unknown',
    saved: [],
    ...overrides
  }
  return {
    key,
    entry,
    name: entry.name,
    suffix: null,
    state: 'nearby',
    tone: 'info',
    label: 'Nearby',
    detail: '',
    remote: false,
    job: null,
    groupName: null
  }
}

function reply (host: string, data: Partial<LanPrinter>): LanPrinter {
  return { host, apiUrl: `http://${host}`, endpointId: null, link: { phase: 'unlinked' }, name: 'Ferret', ...data }
}

function pageWith (found: PrinterTile[]): PrintersPage {
  return {
    found,
    offline: [],
    groups: [],
    other: [],
    printingNow: [],
    welcome: false,
    counts: { printers: 0, printing: 0, ready: 0, needsYou: 0, offline: 0, found: found.length }
  }
}

describe('printers already on the page when Find opens (KAN-12450)', () => {
  it('recognises Nearby by endpoint across LAN changes and retains the original snapshot', () => {
    const page = pageWith([tile('nearby', { endpointId: 'Ferret-ID', host: 'ferret.local' })])
    const listed = listedPrinters(page)
    page.found.splice(0, 1, tile('lan', { endpointId: 'ferret-id', host: '192.168.1.22' }))
    expect(alreadyListed(listed, page.found[0])).toBe(true)
    expect(alreadyListed(listed, tile('new', { endpointId: 'other', host: 'ferret.local' }))).toBe(false)
  })

  it('uses the serial for older replies and never matches a shared display name alone', () => {
    const listed = listedPrinters(pageWith([tile('first', { lan: reply('192.168.1.20', { serial: 'M1-123' }) })]))
    expect(alreadyListed(listed, tile('second', { lan: reply('192.168.1.21', { serial: 'm1-123' }) }))).toBe(true)
    expect(alreadyListed(listed, tile('new', { host: '192.168.1.23' }))).toBe(false)
  })

  it('normalises saved hostnames, LAN aliases and serial-derived names across sections', () => {
    const page = pageWith([])
    const saved = tile('saved', {
      saved: [{ apiUrl: 'http://Den.local.:7125', socketUrl: 'ws://den.local:7125/websocket', name: 'Den', active: false }]
    })
    page.groups.push({ id: 'local', name: 'Saved', tiles: [saved], editable: false, summary: '', summaryTone: 'ok' })
    page.offline.push(tile('offline', { name: 'Ferret · 1234' }))
    page.other.push(tile('other', { host: 'another.local' }))
    const listed = listedPrinters(page)
    expect(alreadyListed(listed, tile('lan', { lan: reply('192.168.1.22', { aliases: ['den'] }) }))).toBe(true)
    expect(alreadyListed(listed, tile('lan', { lan: reply('192.168.1.23', { mdnsHost: 'Muon-Ferret-1234.local' }) }))).toBe(true)
    expect(alreadyListed(listed, tile('lan', { host: 'ANOTHER.local.' }))).toBe(true)
    expect(alreadyListed(listed, tile('lan', { name: 'Ferret · 5678' }))).toBe(false)
  })

  it("offers a printer that isn't linked at an offline account printer's old address (KAN-12896)", () => {
    const page = pageWith([])
    page.offline.push(tile('bench', {
      name: 'Bench 1',
      endpointId: 'aaa',
      cloud: { id: 'aaa', secure_name: 'abc.muonlan.net' } as DirectoryEntry['cloud'],
      saved: [{ apiUrl: 'http://192.168.1.20', socketUrl: 'ws://192.168.1.20/websocket', name: 'Bench 1', active: false }]
    }))
    const listed = listedPrinters(page)
    const found = (link: LanPrinter['link']) => tile('lan', {
      host: '192.168.1.20',
      lan: reply('192.168.1.20', { serial: 'M1-999', mdnsHost: 'muon-sloe-1111.local', link })
    })
    expect(alreadyListed(listed, found({ phase: 'unlinked' }))).toBe(false)
    expect(alreadyListed(listed, found({ phase: 'unsupported' }))).toBe(false)
    // Linked, or not read: it may be the renamed account printer itself, which is offered once.
    expect(alreadyListed(listed, found({ phase: 'linked' }))).toBe(true)
    expect(alreadyListed(listed, found({ phase: 'unreachable' }))).toBe(true)
  })
})
