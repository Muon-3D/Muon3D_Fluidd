import { describe, expect, it } from 'vitest'
import { parseKnob, parseSwitch } from '../api'
import { allApplied, emptyStaged, pendingChanges, stageKnob, stageSwitch, withStaged } from '../staging'

const knobs = [parseKnob({ id: 'wifi_change', value: 'anyone' })!, parseKnob({ id: 'plate_clear', value: 'owner', read_only: true })!]
const switches = [parseSwitch({ id: 'hotspot_change_confirm', value: false })!]

describe('staged security edits (KAN-9231)', () => {
  it('stages, shows over the printer value, and takes an edit back by choosing the printer value again', () => {
    let s = stageKnob(emptyStaged(), knobs, 'wifi_change', 'owner')
    expect(withStaged(knobs, s)[0].value).toBe('owner')
    expect(pendingChanges(knobs, switches, s)).toEqual([{ kind: 'knob', id: 'wifi_change', value: 'owner' }])
    s = stageKnob(s, knobs, 'wifi_change', 'anyone')
    expect(pendingChanges(knobs, switches, s)).toEqual([])
  })

  it('never sends a read-only row or an unknown id', () => {
    const s = stageKnob(stageKnob(emptyStaged(), knobs, 'plate_clear', 'anyone'), knobs, 'nope', 'x')
    expect(pendingChanges(knobs, switches, s)).toEqual([])
  })

  it('stages switches too, and reports applied only when the printer shows every change', () => {
    const s = stageSwitch(stageKnob(emptyStaged(), knobs, 'wifi_change', 'owner'), switches, 'hotspot_change_confirm', true)
    const changes = pendingChanges(knobs, switches, s)
    expect(changes).toHaveLength(2)
    expect(allApplied(knobs, switches, changes)).toBe(false)
    const now = [{ ...knobs[0], value: 'owner' }, knobs[1]]
    expect(allApplied(now, switches, changes)).toBe(false)
    expect(allApplied(now, [{ ...switches[0], value: true }], changes)).toBe(true)
  })
})
