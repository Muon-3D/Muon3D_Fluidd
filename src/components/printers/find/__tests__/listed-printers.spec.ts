import { describe, expect, it, vi } from 'vitest'
import type { PrintersPage, PrinterTile } from '@/services/printers-page/model'
import { alreadyListed, listedPrinters } from '../listed-printers'

vi.mock('@/services/muon-cloud/discovery', () => ({}))

function tile (key: string, entry: Record<string, unknown>): PrinterTile {
  return { key, entry: { saved: [], name: 'Ferret', ...entry } } as PrinterTile
}

function pageWith (found: PrinterTile[]): PrintersPage {
  return {
    found, offline: [], groups: [], other: [], printingNow: [], welcome: false,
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
    const listed = listedPrinters(pageWith([tile('first', { lan: { serial: 'M1-123' } })]))
    expect(alreadyListed(listed, tile('second', { lan: { serial: 'm1-123' } }))).toBe(true)
    expect(alreadyListed(listed, tile('new', { host: '192.168.1.23' }))).toBe(false)
  })

  it('normalises saved hostnames, LAN aliases and serial-derived names across sections', () => {
    const page = pageWith([])
    page.groups.push({ id: 'local', name: 'Saved', tiles: [tile('saved', { saved: [{ apiUrl: 'http://Den.local.:7125' }] })], editable: false, summary: '', summaryTone: 'ok' })
    page.offline.push(tile('offline', { name: 'Ferret · 1234' }))
    page.other.push(tile('other', { host: 'another.local' }))
    const listed = listedPrinters(page)
    expect(alreadyListed(listed, tile('lan', { lan: { aliases: ['den'] } }))).toBe(true)
    expect(alreadyListed(listed, tile('lan', { lan: { mdnsHost: 'Muon-Ferret-1234.local' } }))).toBe(true)
    expect(alreadyListed(listed, tile('lan', { host: 'ANOTHER.local.' }))).toBe(true)
    expect(alreadyListed(listed, tile('lan', { name: 'Ferret · 5678' }))).toBe(false)
  })
})
