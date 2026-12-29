import { machineState, NOTHING_KNOWN, type MachineFacts, type MachineState } from '../state'
import { axesAt, EXAMPLES, FITTED, stateAt } from '../examples'

const facts = (printer: Record<string, any> = {}, more: Partial<MachineFacts> = {}): MachineFacts => ({ printer, arrived: true, online: true, ready: true, ...more })
const said = (conditions: Record<string, unknown>, more: Record<string, any> = {}) => machineState(facts({ m1_machine: { conditions, ...more } }))

describe('the machine’s state, from what the printer reports', () => {
  it('knows nothing before the first status, and only that nobody answers without a connection', () => {
    expect(machineState(facts({ bed_removal_detector: { bedRemoved: true } }, { arrived: false }))).toEqual(NOTHING_KNOWN)
    expect(machineState(facts({}, { arrived: false, online: false })).activity).toBe('offline')
  })

  it('takes the printer’s own word before any single sensor', () => {
    const printer = { m1_machine: { conditions: { plate: 'absent', toolhead: 'disconnected', column: 'unlocked', filament: 'present' } }, bed_removal_detector: { bedRemoved: false }, 'mcu toolhead': { non_critical_disconnected: false } }
    expect(machineState(facts(printer))).toMatchObject({ plate: 'off', connector: 'off', lever: 'open', spine: 'up', filament: 'loaded' })
  })

  it('leaves unknown what the printer hasn’t settled on', () => {
    expect(said({ plate: 'unknown', column: 'reading' })).toMatchObject({ plate: 'unknown', lever: 'unknown', spine: 'unknown' })
    expect(said({ plate: 'some new word' }).plate).toBe('unknown')
  })

  it('goes by each sensor on a printer without its own word, and tells "no sensor" from "off"', () => {
    expect(machineState(facts({ bed_removal_detector: { bedRemoved: true }, 'mcu toolhead': { non_critical_disconnected: true }, z_power: { z: 'absent' }, 'filament_switch_sensor filament_sensor_toolhead': { enabled: true, filament_detected: true } })))
      .toMatchObject({ plate: 'off', connector: 'off', spine: 'folded', lever: 'unknown', filament: 'loaded' })
    expect(machineState(facts())).toMatchObject({ plate: 'unsensed', connector: 'unsensed', spine: 'unsensed', lever: 'unsensed', filament: 'unsensed' })
  })

  it('never says the plate is empty by itself: only once somebody has confirmed it', () => {
    expect(machineState(facts({ print_stats: { state: 'complete' } })).part).toBe('unsensed')
    expect(said({ plate_cleared: null }).part).toBe('unknown')
    expect(said({ plate_cleared: false }).part).toBe('left')
    expect(said({ plate_cleared: true }).part).toBe('none')
    expect(machineState(facts({ print_stats: { state: 'printing' } })).part).toBe('growing')
  })

  it('names the axis that was seen to be homed, whatever Klipper calls homed meanwhile', () => {
    const homing = (homed: string, seen?: MachineFacts['homing']) => machineState(facts({ toolhead: { homed_axes: homed } }, { homing: seen })).homing
    expect([homing('xyz', 'y'), homing('', 'x'), homing('xy', 'unknown'), homing('')]).toEqual(['y', 'x', 'unknown', 'none'])
  })

  it.each(['shutdown', 'error'])('keeps the picture frozen during an update while firmware reports %s', state => {
    const updating = { ready: false, updating: true }
    const printer = { webhooks: { state } }
    expect(machineState(facts(printer, updating)).activity).toBe('stopped')
    expect(machineState(facts(printer, { ...updating, online: false })).activity).toBe('offline')
    expect(machineState(facts({}, updating)).activity).toBe('updating')
  })

  it('says what it is doing: a stop before everything but a lost connection, a pause before a fault', () => {
    const doing = (printer: Record<string, any>, more: Partial<MachineFacts> = {}) => machineState(facts(printer, more)).activity
    expect(doing({ print_stats: { state: 'printing' } }, { online: false })).toBe('offline')
    expect(doing({ webhooks: { state: 'shutdown' }, print_stats: { state: 'printing' } }, { ready: false })).toBe('stopped')
    expect(doing({ print_stats: { state: 'paused' }, m1_machine: { faults: ['fan_fault'] } })).toBe('paused')
    expect(doing({ print_stats: { state: 'printing' }, m1_machine: { activity: 'waiting' } })).toBe('waiting')
    expect(doing({ m1_machine: { faults: ['hotend_failed'] } })).toBe('fault')
    expect(doing({ m1_machine: { activity: 'busy' } })).toBe('moving')
    expect(doing({})).toBe('idle')
  })

  it('says the filament ran out only when the printer does', () => {
    expect(machineState(facts({ print_stats: { state: 'paused' }, m1_machine: { pause_reason: 'filament_out' } })).runOut).toBe(true)
    expect(machineState(facts({ print_stats: { state: 'paused' }, m1_machine: { pause_reason: 'user' } })).runOut).toBe(false)
  })
})

describe('the stories of the preview', () => {
  it('have a story for everything the machine can say', () => {
    const told = new Set(EXAMPLES.flatMap(e => [e.before, ...e.steps.map(s => s.set)].flatMap(s => Object.keys(s ?? {}))))
    expect(Object.keys(FITTED).filter(k => !told.has(k))).toEqual([])
  })

  it('show "unknown" for each thing that can be unknown', () => {
    const nothing = stateAt(EXAMPLES.find(e => e.name === 'nothing')!, 0)
    const can = (Object.keys(NOTHING_KNOWN) as Array<keyof MachineState>).filter(k => NOTHING_KNOWN[k] === 'unknown')
    expect(can.filter(k => nothing[k] !== 'unknown')).toEqual([])
  })

  it('begin and end where they say, with names of their own', () => {
    expect(new Set(EXAMPLES.map(e => e.name)).size).toBe(EXAMPLES.length)
    const plate = EXAMPLES.find(e => e.name === 'plate')!
    expect([0, 1000, 5000].map(at => stateAt(plate, at).plate)).toEqual(['on', 'off', 'on'])
    expect(axesAt(EXAMPLES.find(e => e.name === 'homing')!, 9000)).toMatchObject({ x: 100, y: 66, z: 0 })
  })
})
