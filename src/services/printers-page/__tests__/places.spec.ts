import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { addFound, holdPlaces, keepPlaces, Places, REST_MS, watchPresses } from '../places'
import type { PrintersPage, PrinterTile } from '../model'

// KAN-13615: a printer keeps its place while somebody presses, or has a menu open.

const tile = (name: string, over: Record<string, unknown> = {}, entry: Record<string, unknown> = {}): PrinterTile => ({
  key: `found:${name}`, name, state: 'ready', detail: 'Ready', ...over, entry: { key: (over.key as string) ?? `found:${name}`, endpointId: name.toLowerCase(), saved: [], ...entry }
}) as unknown as PrinterTile
const page = (found: PrinterTile[], mine: PrinterTile[] = []): PrintersPage => ({
  printingNow: [], groups: [{ id: 'mine', name: 'Your printers', tiles: mine }], found, offline: [], other: [], counts: {}, welcome: false
}) as unknown as PrintersPage
const order = (p: PrintersPage) => [p.groups[0].tiles, p.found].map(list => list.map(t => t.name))

describe('the order of the page', () => {
  let now: PrintersPage
  let vm: { page: PrintersPage, tick: number, $nextTick: () => Promise<void> }
  let end: () => void
  const nearby = page([tile('Ash'), tile('Birch'), tile('Cedar')])
  /** Birch is in the account by now, and is drawn there. */
  const moved = page([tile('Ash'), tile('Cedar')], [tile('Birch', { key: 'cloud:birch', detail: 'Ready, 24°' })])
  const comes = async (next: PrintersPage) => {
    now = next
    vm.tick++
    await vm.$nextTick()
  }
  const send = (type: string, init: Record<string, unknown> = {}) => window.dispatchEvent(Object.assign(new Event(type), init))

  beforeEach(() => {
    vi.useFakeTimers()
    now = nearby
    const places = new Places()
    end = watchPresses()
    vm = new Vue({ data: () => ({ tick: 0 }), computed: { page (): PrintersPage { return (this as unknown as { tick: number }).tick >= 0 ? places.of(now) : now } } }) as unknown as typeof vm
    expect(order(vm.page)).toEqual([[], ['Ash', 'Birch', 'Cedar']])
  })
  afterEach(() => {
    end()
    vi.runAllTimers()
    vi.useRealTimers()
  })

  it('follows what comes in, as ever, while nobody presses', async () => {
    await comes(moved)
    expect(order(vm.page)).toEqual([['Birch'], ['Ash', 'Cedar']])
  })

  it.each([
    ['a finger', () => send('touchstart', { touches: [1] }), () => send('touchend', { touches: [] })],
    ['the mouse', () => send('pointerdown', { pointerType: 'mouse' }), () => send('pointerup', { pointerType: 'mouse' })]
  ])('stands still while %s is down, and until a little after', async (_, down, up) => {
    down()
    await comes(moved)
    expect(order(vm.page)).toEqual([[], ['Ash', 'Birch', 'Cedar']])
    // The same card, by its key, with what is said of Birch by now.
    expect(vm.page.found[1]).toMatchObject({ key: 'found:Birch', detail: 'Ready, 24°' })
    up()
    vi.advanceTimersByTime(REST_MS - 50)
    expect(order(vm.page)[0]).toEqual([])
    vi.advanceTimersByTime(60)
    expect(order(vm.page)).toEqual([['Birch'], ['Ash', 'Cedar']])
  })

  it('stands still while a menu is open, through a press on something else', async () => {
    const release = holdPlaces()
    await comes(moved)
    send('touchstart', { touches: [1] })
    send('touchend', { touches: [] })
    vi.advanceTimersByTime(60_000)
    expect(order(vm.page)[0]).toEqual([])
    release()
    release()
    vi.advanceTimersByTime(REST_MS + 10)
    expect(order(vm.page)[0]).toEqual(['Birch'])
  })

  it('a printer found while a menu is open is drawn after all the others, but never while a finger is down', async () => {
    const more = page([tile('Aspen'), tile('Ash'), tile('Birch'), tile('Cedar')])
    const late = () => vm.page.late?.map(t => t.name)
    send('touchstart', { touches: [1] })
    const release = holdPlaces()
    await comes(more)
    expect(late()).toBeUndefined()
    send('touchend', { touches: [] })
    vi.advanceTimersByTime(REST_MS + 10)
    expect(late()).toEqual(['Aspen'])
    // Another press: what is there stays, and the next one waits.
    send('touchstart', { touches: [1] })
    await comes(page([tile('Alder'), tile('Aspen', { detail: 'Ready, 24°' }), tile('Ash'), tile('Birch'), tile('Cedar')]))
    expect(late()).toEqual(['Aspen'])
    expect(vm.page.late![0].detail).toBe('Ready, 24°')
    send('touchend', { touches: [] })
    vi.advanceTimersByTime(REST_MS + 10)
    expect(late()).toEqual(['Aspen', 'Alder'])
    expect(order(vm.page)).toEqual([[], ['Ash', 'Birch', 'Cedar']])
    // Closed: each goes to its own place.
    release()
    vi.advanceTimersByTime(REST_MS + 10)
    expect(late()).toBeUndefined()
    expect(order(vm.page)[1]).toEqual(['Alder', 'Aspen', 'Ash', 'Birch', 'Cedar'])
  })

  it('a finger whose button went away with its press is up when its pointer is; one that scrolls is still down', async () => {
    const finger = { pointerId: 7, pointerType: 'touch' }
    send('pointerdown', finger)
    send('touchstart', { touches: [1] })
    await comes(moved)
    send('pointercancel', finger)
    vi.advanceTimersByTime(REST_MS + 10)
    expect(order(vm.page)[0]).toEqual([])
    send('pointerdown', finger)
    send('pointerup', finger)
    vi.advanceTimersByTime(REST_MS + 10)
    expect(order(vm.page)[0]).toEqual(['Birch'])
  })

  it('with one finger still down it stands still, and a press whose end is lost lets go by itself', async () => {
    send('touchstart', { touches: [1, 2] })
    send('touchend', { touches: [1] })
    await comes(moved)
    vi.advanceTimersByTime(5000)
    expect(order(vm.page)[0]).toEqual([])
    vi.advanceTimersByTime(6000)
    expect(order(vm.page)[0]).toEqual(['Birch'])
  })
})

describe('what a held place says', () => {
  it('the printer\'s new state, and where it is by now, unless the page shows only one state', () => {
    const was = tile('Oak', {}, { host: '10.0.0.5' })
    const is = tile('Oak', { key: 'cloud:oak', state: 'printing' }, { host: '10.0.0.9' })
    const keep = (byState?: boolean) => keepPlaces(page([was]), page([], [is]), byState).found[0]
    expect(keep()).toMatchObject({ key: 'found:Oak', state: 'printing', entry: { host: '10.0.0.9' } })
    expect(keep(true)).toBe(was)
  })

  const held = (was: PrinterTile, is: PrinterTile) => keepPlaces(page([was]), page([], [is])).found[0]

  it('never another printer\'s: not at the same address, nor under the same name', () => {
    const oak = tile('Oak', {}, { endpointId: 'oak', host: '10.0.0.5' })
    expect(held(oak, tile('Hazel', {}, { endpointId: 'hazel', host: '10.0.0.5' }))).toBe(oak)
    expect(held(oak, tile('Oak', {}, { endpointId: 'another', host: '10.0.0.5' }))).toBe(oak)
    const nameless = tile('Oak', {}, { endpointId: null, host: '10.0.0.5' })
    expect(held(nameless, tile('Hazel', {}, { endpointId: 'hazel', host: '10.0.0.5' }))).toBe(nameless)
  })

  it('goes on with the printer whose id is known by now, at the same address under the same name', () => {
    const was = tile('Oak', {}, { endpointId: null, host: '10.0.0.5' })
    expect(held(was, tile('Oak', { key: 'cloud:oak', detail: 'new' }, { endpointId: 'oak', host: '10.0.0.5' }))).toMatchObject({ key: 'found:Oak', detail: 'new' })
  })

  it('one found at the address of a printer that is there already is not drawn twice', () => {
    const was = page([tile('10.0.0.5', {}, { endpointId: null, host: '10.0.0.5' })])
    expect(addFound(was, page([tile('Oak', {}, { host: '10.0.0.5' })]))).toBe(was)
  })

  it('one that would be another kind of card waits with all it says', () => {
    const was = tile('Oak')
    expect(held(was, tile('Oak', {}, { beside: { access: 'locked' } }))).toBe(was)
  })
})
