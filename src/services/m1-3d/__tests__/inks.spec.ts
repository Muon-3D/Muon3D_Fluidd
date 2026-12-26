import { LiveSync } from '../live-sync'
import { FITTED } from '../look/clips/examples'
import type { MachineState } from '../look/clips/state'

const machine = (part: Partial<MachineState> = {}): MachineState => ({ ...FITTED, part: 'growing', colour: 0xff0000, ...part })
/** A print that has got to line `done`, as the file's read position says. */
const at = (sync: LiveSync, done: number, now: number, part: Partial<MachineState> = {}) => {
  sync.setFileDone(done)
  sync.setMachine(machine(part), now)
  return sync.frame(now).inks
}

describe('the colours of the print, line by line', () => {
  it('keeps what is laid in its colour: a change holds from where the print has got to', () => {
    const sync = new LiveSync()
    expect(at(sync, 0, 0)).toEqual([])
    expect(at(sync, 500, 1, { colour: 0x0000ff })).toEqual([{ from: 0, colour: 0xff0000 }, { from: 500, colour: 0x0000ff }])
    expect(at(sync, 900, 2, { colour: 0x00ff00 })).toEqual([{ from: 0, colour: 0xff0000 }, { from: 500, colour: 0x0000ff }, { from: 900, colour: 0x00ff00 }])
  })

  it('doesn’t repaint a finished print when the filament is taken out and another is loaded', () => {
    const sync = new LiveSync()
    at(sync, 0, 0)
    at(sync, 800, 1, { part: 'left' })
    expect(at(sync, 800, 2, { colour: 'unknown', filament: 'empty' })).toEqual([{ from: 0, colour: 0xff0000 }])
    expect(at(sync, 800, 3, { colour: 0x0000ff })).toEqual([{ from: 0, colour: 0xff0000 }, { from: 800, colour: 0x0000ff }])
  })

  it('makes up no border for a change nobody saw: all in the present colour', () => {
    const later = new LiveSync()
    expect(at(later, 700, 0, { colour: 0x0000ff })).toEqual([{ from: 0, colour: 0x0000ff }])
    for (const away of [(s: LiveSync) => s.unseen(), (s: LiveSync) => s.setMachine(machine({ activity: 'offline' }), 1)]) {
      const sync = new LiveSync()
      at(sync, 100, 0)
      at(sync, 300, 0, { colour: 0x0000ff })
      away(sync)
      expect(at(sync, 900, 2, { colour: 0x00ff00 })).toEqual([{ from: 0, colour: 0x00ff00 }])
    }
  })

  it('keeps the borders over a lost connection that changed nothing, and starts afresh with a new print', () => {
    const sync = new LiveSync()
    at(sync, 100, 0)
    at(sync, 300, 1, { colour: 0x0000ff })
    sync.setMachine(machine({ activity: 'offline' }), 2)
    expect(at(sync, 400, 3, { colour: 0x0000ff })).toHaveLength(2)
    sync.newPrint()
    expect(sync.frame(4).inks).toEqual([])
  })
})
