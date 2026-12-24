/**
 * KAN-13766: on 24 Dec 2026 a person chose Wellie in the browser's Bluetooth list and got a page called "M1", at /m1-c120;
 * Maple the same at /m1-e5ca. The next time it was called Wellie. The radio has no room for the whole name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bluetoothOnly, cloudState, rememberBluetoothOnly, reachablePrinters } from '@/services/muon-cloud/state'
import { slugForCloudPrinter } from '@/services/printer-pages/slug'
import { askOwnName, NAME_WAIT_MS } from '../own-name'
import { shortName } from '../webBluetooth'

const ID = 'c1'.repeat(32)
const page = () => slugForCloudPrinter(reachablePrinters().find(p => p.id === ID)!)
const says = (body: object, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }))

beforeEach(() => {
  bluetoothOnly.names = {}
  cloudState.printers = []
})
afterEach(() => { vi.useRealTimers() })

describe('KAN-13766: a name the radio had no room for', () => {
  it('is the one printer known here whose letters fit; two that fit, or none, and it stays unsaid', () => {
    expect(shortName('muon-m1-mape5ca')).toBeNull()
    cloudState.printers = [{ id: 'a', name: 'Maple · E5CA', online: true }, { id: 'b', name: 'Birch · E5CA', online: true }] as never
    expect(shortName('muon-m1-mape5ca')).toBe('Maple')
    expect(shortName('muon-m1-mape5cb')).toBeNull()
    cloudState.printers = [{ id: 'a', name: 'Maple · E5CA', online: true }, { id: 'b', name: 'Mapleton · E5CA', online: true }] as never
    expect(shortName('muon-m1-mape5ca')).toBeNull()
  })
})

describe('KAN-13766: the printer\'s own name from the first moment', () => {
  it('the radio gave only its model: the printer is asked, and its page has its name from the start', async () => {
    rememberBluetoothOnly(ID, 'M1 · c120')
    expect(page()).toBe('m1-c120')
    // It gives the name it was born with in small letters.
    await askOwnName(ID, says({ result: { name: 'wellie', suffix: 'c120' } }))
    expect(page()).toBe('wellie-c120')
    expect(bluetoothOnly.names[ID]).toBe('Wellie · c120')
  })

  it('a slow answer holds the page up for a second and a half at most, and is taken when it comes', async () => {
    vi.useFakeTimers()
    rememberBluetoothOnly(ID, 'M1 · c120')
    let answer: (r: Response) => void = () => {}
    const asked = askOwnName(ID, () => new Promise(resolve => { answer = resolve }))
    await vi.advanceTimersByTimeAsync(NAME_WAIT_MS)
    await asked
    expect(page()).toBe('m1-c120')
    answer(new Response(JSON.stringify({ result: { name: 'Wellie', suffix: 'c120' } })))
    await vi.advanceTimersByTimeAsync(10)
    expect(page()).toBe('wellie-c120')
  })

  it('a name that is known is not waited for, and the model never takes its place', async () => {
    rememberBluetoothOnly(ID, 'Wellie · c120')
    rememberBluetoothOnly(ID, 'M1 · c120')
    expect(page()).toBe('wellie-c120')
    await askOwnName(ID, () => new Promise(() => {}))
    expect(page()).toBe('wellie-c120')
  })

  it('a name its owner has changed is taken over', async () => {
    rememberBluetoothOnly(ID, 'Wellie · c120')
    await askOwnName(ID, says({ result: { name: 'Living Room', suffix: 'c120' } }))
    await vi.waitFor(() => expect(page()).toBe('living-room-c120'))
  })

  it('a printer that will not say, or an account that names it, changes nothing', async () => {
    rememberBluetoothOnly(ID, 'M1 · c120')
    await askOwnName(ID, says({ error: 'policy' }, 403))
    expect(page()).toBe('m1-c120')
    cloudState.printers = [{ id: ID, name: 'Workshop' }] as never
    const ask = says({ result: { name: 'Wellie', suffix: 'c120' } })
    await askOwnName(ID, ask)
    expect(ask).not.toHaveBeenCalled()
  })
})
