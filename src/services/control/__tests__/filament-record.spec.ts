import { describe, expect, it } from 'vitest'
import { MUON_CLEAR_FILAMENT, muonSetFilamentCommand, readFilamentRecord } from '../filament-record'
import { savedMaterialColour, savedMaterialName } from '../model'

const rec = (over: Record<string, unknown> = {}) => ({ muon_filament: { v: 1, loaded: true, material: 'PLA', colour: '#E8A53B', name: 'Sunrise', brand: null, remaining_g: null, source: 'user', ...over } })

describe('readFilamentRecord (KAN-9485 part C, read only)', () => {
  it('reads a present, loaded record', () => {
    expect(readFilamentRecord(rec())).toEqual({ loaded: true, material: 'PLA', colour: '#E8A53B', name: 'Sunrise', source: 'user' })
  })
  it('loaded=false keeps material, colour and name', () => {
    expect(readFilamentRecord(rec({ loaded: false }))).toMatchObject({ loaded: false, material: 'PLA', colour: '#E8A53B' })
  })
  it('missing (an older printer) is null, so callers fall back', () => {
    expect(readFilamentRecord({ muon_material: '"PLA"' })).toBeNull()
    expect(readFilamentRecord(undefined)).toBeNull()
    expect(readFilamentRecord(null)).toBeNull()
  })
  it.each([
    ['not an object', { muon_filament: 'PLA' }],
    ['an array', { muon_filament: [] }],
    ['unknown version', rec({ v: 2 })],
    ['loaded not a boolean', rec({ loaded: 'yes' })],
    ['material off the allowlist', rec({ material: 'PLA; M104' })],
    ['material too long', rec({ material: 'A'.repeat(17) })],
    ['colour not hex', rec({ colour: 'red' })],
    ['loaded with no material', rec({ material: null })]
  ])('malformed (%s) is null', (_n, vars) => {
    expect(readFilamentRecord(vars)).toBeNull()
  })
  it('null colour and name are fine; a lower-case material is upper-cased; an unknown source is null', () => {
    expect(readFilamentRecord(rec({ colour: null, name: null, material: 'petg-cf', source: 'x' }))).toEqual({ loaded: true, material: 'PETG-CF', colour: null, name: null, source: null })
  })
})

describe('the record feeds savedMaterialName and savedMaterialColour', () => {
  it('record present: it wins over the legacy variables', () => {
    const vars = { ...rec({ material: 'PETG', colour: '#2F63C6' }), muon_material: '"PLA"', muon_material_colour: 'E8A53B' }
    expect(savedMaterialName(vars)).toBe('PETG')
    expect(savedMaterialColour(vars)).toBe('#2F63C6')
  })
  it('loaded=false is nothing, even though the legacy variables still hold the old material', () => {
    const vars = { ...rec({ loaded: false }), muon_material: '"PLA"', muon_material_colour: 'E8A53B' }
    expect(savedMaterialName(vars)).toBeNull()
    expect(savedMaterialColour(vars)).toBeNull()
  })
  it('no record, or a malformed one: today\'s legacy behaviour', () => {
    expect(savedMaterialName({ muon_material: '"PLA"', muon_material_colour: 'E8A53B' })).toBe('PLA')
    expect(savedMaterialColour({ muon_material: '"PLA"', muon_material_colour: 'E8A53B' })).toBe('#E8A53B')
    const bad = { ...rec({ material: 'PLA; M104' }), muon_material: '"ABS"' }
    expect(savedMaterialName(bad)).toBe('ABS')
  })
})

describe('muonSetFilamentCommand: the same patterns as the panel allowlist (PR #693) (KAN-9484)', () => {
  it('builds the quoted-colour line, NAME only when given', () => {
    expect(muonSetFilamentCommand({ material: 'PLA', colour: '#e8a53b', source: 'user' })).toBe('MUON_SET_FILAMENT MATERIAL=PLA COLOUR="#E8A53B" SOURCE=user')
    expect(muonSetFilamentCommand({ material: 'PETG-CF', colour: null, name: 'Sunrise (matte)', source: 'file' })).toBe('MUON_SET_FILAMENT MATERIAL=PETG-CF NAME="Sunrise (matte)" SOURCE=file')
  })
  it.each([
    ['17-character material', { material: 'A'.repeat(17) }],
    ['empty material', { material: '' }],
    ['material with a quote', { material: 'PLA"' }],
    ['material with a semicolon', { material: 'PLA;M104' }],
    ['colour not hex', { material: 'PLA', colour: 'red' }],
    ['name with a quote', { material: 'PLA', name: 'a"b' }],
    ['name over 40', { material: 'PLA', name: 'x'.repeat(41) }],
    ['bad source', { material: 'PLA', source: 'cloud' as unknown as 'user' }]
  ])('refuses %s', (_n, over) => {
    expect(muonSetFilamentCommand({ source: 'user', ...over })).toBeNull()
  })
  it('clear takes no argument', () => {
    expect(MUON_CLEAR_FILAMENT).toBe('MUON_CLEAR_FILAMENT')
  })
})
