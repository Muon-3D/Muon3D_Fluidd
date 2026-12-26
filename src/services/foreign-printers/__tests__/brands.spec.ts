import { describe, expect, it } from 'vitest'
import { FOREIGN_BRANDS, foreignBrand } from '../brands'
import type { ForeignKind } from '../types'

const DIRECT: ForeignKind[] = ['moonraker', 'octoprint', 'creality', 'elegoo-cc']
const BRIDGE: ForeignKind[] = ['bambu', 'prusalink', 'anycubic']
const ALL: ForeignKind[] = [...DIRECT, ...BRIDGE]

describe('FOREIGN_BRANDS', () => {
  it('lists every direct and bridge brand exactly as written for the picker', () => {
    expect(FOREIGN_BRANDS).toEqual([
      {
        kind: 'moonraker',
        label: 'Klipper (Moonraker)',
        formFactor: 'bed-slinger',
        via: 'direct',
        steps: ['Enable browser access in Moonraker’s authorization settings.']
      },
      {
        kind: 'octoprint',
        label: 'OctoPrint',
        formFactor: 'bed-slinger',
        via: 'direct',
        steps: ['In Settings > API, enable Allow Cross Origin Resource Sharing, then restart OctoPrint.']
      },
      {
        kind: 'creality',
        label: 'Creality (stock firmware)',
        formFactor: 'open-frame',
        via: 'direct',
        steps: ['Connect the printer and this browser to the same local network.']
      },
      {
        kind: 'elegoo-cc',
        label: 'Elegoo Centauri Carbon',
        formFactor: 'enclosed',
        model: 'Centauri Carbon',
        via: 'direct',
        steps: ['Connect the printer and this browser to the same local network.']
      },
      {
        kind: 'bambu',
        label: 'Bambu Lab',
        formFactor: 'enclosed',
        via: 'm1',
        steps: ['Enable LAN Only mode on the printer.', 'Enable Developer Mode and LAN mode liveview if desired.', 'Connect it through an M1 bridge.'],
        docs: 'https://wiki.bambulab.com/en/knowledge-sharing/enable-lan-mode'
      },
      {
        kind: 'prusalink',
        label: 'Prusa (PrusaLink)',
        formFactor: 'bed-slinger',
        via: 'm1',
        steps: ['Enable and configure PrusaLink on the printer.', 'Connect it through an M1 bridge.'],
        docs: 'https://help.prusa3d.com/article/prusa-connect-and-prusalink-explained_302608?product=prusa-connect'
      },
      {
        kind: 'anycubic',
        label: 'Anycubic',
        formFactor: 'bed-slinger',
        via: 'm1',
        steps: ['Bind the printer to your local network using its setup guide.', 'Connect it through an M1 bridge.'],
        docs: 'https://wiki.anycubic.com/en/fdm-3d-printer/kobra-3-combo/network-connection-guide'
      }
    ])
  })

  it('has one entry per kind, in the direct-then-bridge order', () => {
    expect(FOREIGN_BRANDS.map(brand => brand.kind)).toEqual(ALL)
    expect(new Set(FOREIGN_BRANDS.map(brand => brand.kind)).size).toBe(ALL.length)
  })

  it('marks the four browser-direct brands direct and the other three as M1 bridges', () => {
    for (const kind of DIRECT) expect(foreignBrand(kind).via).toBe('direct')
    for (const kind of BRIDGE) expect(foreignBrand(kind).via).toBe('m1')
  })

  it('gives every brand a label, a form factor and at least one step', () => {
    for (const brand of FOREIGN_BRANDS) {
      expect(brand.label.trim()).not.toBe('')
      expect(['enclosed', 'open-frame', 'bed-slinger']).toContain(brand.formFactor)
      expect(brand.steps.length).toBeGreaterThan(0)
      for (const step of brand.steps) expect(step.trim()).not.toBe('')
    }
  })

  it('only names a model for the Elegoo Centauri Carbon', () => {
    expect(FOREIGN_BRANDS.filter(brand => brand.model !== undefined).map(brand => brand.kind)).toEqual(['elegoo-cc'])
    expect(foreignBrand('elegoo-cc').model).toBe('Centauri Carbon')
  })

  it('links setup docs only for bridge brands, over https', () => {
    for (const brand of FOREIGN_BRANDS) {
      if (brand.via === 'm1') {
        expect(brand.docs).toMatch(/^https:\/\//)
      } else {
        expect(brand.docs).toBeUndefined()
      }
    }
  })
})

describe('foreignBrand', () => {
  it.each(ALL)('resolves %s to its own entry in FOREIGN_BRANDS', kind => {
    const brand = foreignBrand(kind)
    expect(brand.kind).toBe(kind)
    expect(brand).toBe(FOREIGN_BRANDS.find(entry => entry.kind === kind))
  })

  it('resolves the labels the picker and tiles show', () => {
    expect(ALL.map(kind => foreignBrand(kind).label)).toEqual([
      'Klipper (Moonraker)',
      'OctoPrint',
      'Creality (stock firmware)',
      'Elegoo Centauri Carbon',
      'Bambu Lab',
      'Prusa (PrusaLink)',
      'Anycubic'
    ])
  })
})
