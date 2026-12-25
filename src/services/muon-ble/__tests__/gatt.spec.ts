/**
 * KAN-13413: a new radio connection that is lost 240 ms after it came up, as measured on Windows with a Realtek adapter on
 * 24 Dec 2026 (steps-bigpc.txt), and what the browser and Windows then do with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { choosePrinter } from '../webBluetooth'
import { GATT_GIVE_UP_MS, LEFTOVER_QUIET_MS, LET_GO_MS } from '../gatt'
import { bluetoothProgress, bluetoothProgressText } from '../progress'
import { openBleLink } from '../link'
import { EID, fakeBluetooth, fakeEndpoint, fakePrinter } from './fakes'

const agent = vi.spyOn(navigator, 'userAgent', 'get')
beforeEach(() => {
  agent.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0')
  vi.useFakeTimers()
})
afterEach(() => { vi.useRealTimers() })

const after = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

/**
 * A printer beside such a computer. `lost`: how many of the new connections are lost 240 ms after they came up. The rules
 * are the measured ones: a lost link is back by itself 210 ms later; a connect() is answered at once while a link is up,
 * and nothing on that connection is ever answered; a link the page hung up lives on for 3050 ms.
 */
function windows (lost: number, services = 1200) {
  const printer = fakePrinter({ name: 'muon-m1-maple-e5ca' })
  const device = printer.device
  const known = device.gatt.getPrimaryService
  let link: 'down' | 'new' | 'leftover' = 'down'
  let connected = false
  let waiting = false
  let dies: ReturnType<typeof setTimeout> | undefined
  const connects: Array<'new' | 'leftover'> = []
  const drop = () => {
    link = 'down'
    clearTimeout(dies)
    if (!connected) return
    connected = false
    device.dispatchEvent(new Event('gattserverdisconnected'))
  }
  device.gatt = {
    get connected () { return connected },
    connect: async () => {
      if (link === 'new' && connected) return device.gatt
      if (link !== 'down') {
        link = 'leftover'
        connects.push('leftover')
        connected = true
        return device.gatt
      }
      waiting = true
      await after(60)
      waiting = false
      link = 'new'
      connects.push('new')
      connected = true
      if (lost-- > 0) {
        setTimeout(() => {
          drop()
          setTimeout(() => { if (link === 'down' && !waiting) link = 'leftover' }, 210)
        }, 240)
      }
      return device.gatt
    },
    disconnect: () => {
      connected = false
      if (link !== 'down') {
        link = 'leftover'
        dies = setTimeout(drop, 3050)
      }
    },
    getPrimaryService: async (uuid: string) => {
      if (link === 'leftover') return new Promise(() => {})
      await after(services)
      return known(uuid)
    }
  }
  return { device, connects, calls: printer.calls }
}

/** How long it took, and what came of it. */
async function timed<T> (work: Promise<T>, within: number): Promise<{ ms: number, value: T }> {
  const started = Date.now()
  const done = work.then(value => ({ ms: Date.now() - started, value }))
  done.catch(() => {})
  await vi.advanceTimersByTimeAsync(within)
  return done
}

describe('KAN-13413: a new connection that is lost at once', () => {
  it.each([
    [1, 1800],
    [2, 2200],
    [5, 3300],
    [12, 5600]
  ])('%i in a row: made again before Windows has the old link back, on the same press, in %i ms at most', async (lost, most) => {
    const printer = windows(lost)
    const { bt } = fakeBluetooth({ chosen: printer.device })
    const { ms, value } = await timed(choosePrinter(), 20_000)
    expect(value.info.endpointId).toBe(EID)
    expect(ms).toBeLessThan(most)
    expect(printer.connects).toEqual(Array(lost + 1).fill('new'))
    // One press, one list.
    expect(bt.requestDevice).toHaveBeenCalledTimes(1)
  })

  it('while the link itself is set up: the same', async () => {
    const printer = windows(2)
    const { value: link } = await timed(openBleLink(fakeEndpoint().endpoint, printer.device), 20_000)
    expect(link.isOpen()).toBe(true)
    // Nothing a lost connection left behind listens twice.
    expect(printer.calls.filter(c => c === 'notify')).toHaveLength(1)
  })

  it('every one of them: it gives up within half a minute, by the printer\'s name', async () => {
    const printer = windows(999)
    fakeBluetooth({ chosen: printer.device })
    await expect(timed(choosePrinter(), GATT_GIVE_UP_MS)).rejects.toThrow("Maple's Bluetooth connection dropped.")
  })
})

describe('a link the computer has kept', () => {
  it('answers a connect at once and nothing after that: it is left after a second, and Windows given its 3 seconds', async () => {
    const printer = windows(0)
    fakeBluetooth({ chosen: printer.device })
    // The page has just hung up: what a reopening meets.
    await timed(choosePrinter(), 2_000)
    printer.device.gatt.disconnect()
    const { ms } = await timed(openBleLink(fakeEndpoint().endpoint, printer.device), 20_000)
    expect(printer.connects).toEqual(['new', 'leftover', 'new'])
    expect(ms).toBeLessThan(4_000 + LEFTOVER_QUIET_MS + LET_GO_MS.windows)
  })
})

describe('a slow computer', () => {
  it('has 3.9 s to look up what is on a new connection', async () => {
    const printer = windows(0, 3_900)
    fakeBluetooth({ chosen: printer.device })
    await timed(choosePrinter(), 5_000)
    expect(printer.connects).toEqual(['new'])
  })

  it('and more on the next one, up to 7.9 s', async () => {
    const printer = windows(0, 7_900)
    fakeBluetooth({ chosen: printer.device })
    const { value } = await timed(choosePrinter(), 45_000)
    expect(value.info.endpointId).toBe(EID)
  })
})

describe('a printer that is not in reach', () => {
  it('a connection that never comes up is tried four times, not ten', async () => {
    const printer = windows(0)
    printer.device.gatt.connect = vi.fn(async () => { throw new DOMException('Connection attempt failed.', 'NetworkError') })
    fakeBluetooth({ chosen: printer.device })
    await expect(timed(choosePrinter(), 10_000)).rejects.toThrow('Bluetooth connection dropped')
    expect(printer.device.gatt.connect).toHaveBeenCalledTimes(4)
  })
})

describe('what the page says meanwhile', () => {
  it('that it goes on, with the number of the try, and nothing once it is over', async () => {
    const printer = windows(2)
    fakeBluetooth({ chosen: printer.device })
    const picking = choosePrinter()
    await vi.advanceTimersByTimeAsync(100)
    expect(bluetoothProgressText()).toBe('Connecting to Maple over Bluetooth…')
    await vi.advanceTimersByTimeAsync(700)
    expect(bluetoothProgressText()).toBe('Still connecting to Maple over Bluetooth (try 3)…')
    await vi.advanceTimersByTimeAsync(5_000)
    await picking
    expect(bluetoothProgress.attempt).toBe(0)
    expect(bluetoothProgressText()).toBeNull()
  })
})

describe('the connection a pick was read over', () => {
  it('is used for the opening that follows, not made again', async () => {
    const printer = fakePrinter()
    fakeBluetooth({ chosen: printer.device })
    await choosePrinter()
    expect(printer.calls).not.toContain('disconnect')
    const { value: link } = await timed(openBleLink(fakeEndpoint().endpoint, printer.device), 10_000)
    expect(link.isOpen()).toBe(true)
    expect(printer.calls).not.toContain('disconnect')
  })

  it('is let go of after a few seconds when nothing follows', async () => {
    const printer = fakePrinter()
    fakeBluetooth({ chosen: printer.device })
    await choosePrinter()
    await vi.advanceTimersByTimeAsync(4_100)
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })
})
